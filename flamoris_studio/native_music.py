"""Native Music uses the existing Studio request/ownership and Controller authority."""
import hashlib
import json
import os
import re
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from flamoris_generation_controller.yue2_native_parameters import NativeYuE2Parameters
from .auth import authenticated_user,current_user,database
from .db import Execution,GenerationRequestRecord
from .generation_requests import existing_request
from .gateway import GatewayError
from .native_music_contract import TEMPLATES,OPERATIONS,Limits


class NativeMusicSubmission(BaseModel):
    model_config=ConfigDict(extra='forbid')
    requestId: uuid.UUID
    operation: Literal['compose','generate']
    parameters: NativeYuE2Parameters


def route():
    return tuple(os.getenv(k,'') for k in ('STUDIO_GENERATION_ENDPOINT','STUDIO_GENERATION_TOKEN','STUDIO_GENERATION_NAMESPACE','STUDIO_MUSIC_NATIVE_ENABLED'))


def enabled():
    return os.getenv('STUDIO_MUSIC_NATIVE_ENABLED','false').lower()=='true'


def access(request,db,user,original_route):
    db.rollback()
    if current_user(request,db)!=user:raise HTTPException(401)
    if route()!=original_route:raise HTTPException(409,'Music configuration changed')


def mount_native_music(app,view,set_status):
    router=APIRouter(prefix='/api/generation/music/native')

    @router.get('/discovery')
    async def discovery(request:Request,db:Session=Depends(database),user:uuid.UUID=Depends(authenticated_user)):
        original_route=route()
        value=await app.state.gateway.discover_native_music() if enabled() else {'compose':False,'generate':False}
        access(request,db,user,original_route)
        return value

    @router.post('/jobs',status_code=201)
    async def submit(input:NativeMusicSubmission,request:Request,db:Session=Depends(database),user:uuid.UUID=Depends(authenticated_user)):
        parameters=input.parameters.model_dump();operation=OPERATIONS[input.operation]
        original=input.model_dump(mode='json',exclude={'requestId'})
        digest=hashlib.sha256(json.dumps(original,sort_keys=True,allow_nan=False).encode()).hexdigest()
        cached=existing_request(db,user,input.requestId,digest,operation)
        if cached is not None:return view(cached,db)
        original_route=route()
        if not enabled():raise GatewayError('unavailable')
        available=await app.state.gateway.discover_native_music()
        if available.get(input.operation) is not True:raise GatewayError('unavailable')
        limits=Limits.model_validate(available.get('limits'))
        p=input.parameters
        if (input.operation=='generate' and (p.semantic.max_duration>limits.maxDuration or p.acoustic.steps>limits.maxSteps or p.acoustic.sampler_name not in limits.samplers or p.acoustic.scheduler not in limits.schedulers)) or (input.operation=='compose' and p.score_source!='generate'):
            raise HTTPException(422,'Music settings exceed configured limits')
        access(request,db,user,original_route)
        execution=Execution(user_id=user,workflow=TEMPLATES[input.operation],category='music',operation=operation,
            request_snapshot={'parameters':parameters,'nativeMusicProfile':available['profile_digest'],'snapshotVersion':1})
        db.add(execution)
        try:
            db.flush();db.add(GenerationRequestRecord(user_id=user,request_id=input.requestId,execution_id=execution.id,request_digest=digest));db.commit()
        except IntegrityError:
            db.rollback();cached=existing_request(db,user,input.requestId,digest,operation)
            if cached is None:raise HTTPException(503,'Music admission unconfirmed') from None
            return view(cached,db)
        try:
            workflow=await app.state.gateway.build_native_music(parameters,input.operation,available['profile_digest'])
            access(request,db,user,original_route)
            fresh=await app.state.gateway.discover_native_music()
            access(request,db,user,original_route)
            if fresh!=available:raise HTTPException(409,'Music profile changed before submission')
        except (GatewayError,HTTPException):
            set_status(db,execution,'failed');raise
        try:
            job=await app.state.gateway.submit(workflow)
            if type(job) is not dict or type(job.get('job_id')) is not str or not re.fullmatch(r'[a-f0-9]{32}',job['job_id']) or job.get('operation')!=operation or job.get('workflow_id')!=workflow or job.get('status') not in {'queued','running','completed','failed','cancelled','unknown'}:
                raise GatewayError('upstream_failure')
            execution.upstream_job_id=job['job_id'];set_status(db,execution,job['status'])
        except GatewayError as error:
            set_status(db,execution,'busy' if error.code=='busy' else 'submission_unknown')
        access(request,db,user,original_route)
        return view(execution,db)

    @router.get('/requests/{request_id}')
    def request_status(request_id:uuid.UUID,db:Session=Depends(database),user:uuid.UUID=Depends(authenticated_user)):
        cached=existing_request(db,user,request_id)
        if cached is None or cached.operation not in OPERATIONS.values():raise HTTPException(404)
        return view(cached,db)

    app.include_router(router)
