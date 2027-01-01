"""Consumer validation of the matched pure native Music specification.

Imports DTO/control specifications only; never Controller runtime/provider code.
"""
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator
from flamoris_generation_controller.yue2_native_parameters import NativeYuE2Parameters
from flamoris_generation_controller.yue2_native_descriptor import NATIVE_YUE2_SOURCE_REVISIONS,native_yue2_controls
from flamoris_generation_controller.yue2_native_graph import NativeYuE2Policy
from .gateway import GatewayError
from .speech_contract import exact

TEMPLATES = {'compose':'music-compose','generate':'music-native-generate'}
OPERATIONS = {'compose':'music.compose','generate':'music.native.generate'}


class Limits(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    maxDuration: float=Field(ge=0.04,le=120,allow_inf_nan=False)
    maxSteps: int=Field(ge=1,le=64)
    samplers: list[str]=Field(min_length=1,max_length=64)
    schedulers: list[str]=Field(min_length=1,max_length=64)

    @field_validator('samplers','schedulers')
    @classmethod
    def choices(cls,value):
        if len(set(value))!=len(value) or any(not re.fullmatch(r'[a-zA-Z0-9_]{1,80}',v) for v in value):
            raise ValueError('Invalid music choices')
        return value


def roles(operation):
    return ([{'port':'score','role':'score','media_kind':'score'}] if operation=='compose' else [
        {'port':'audio','role':'audio','media_kind':'audio'},
        {'port':'score','role':'score','media_kind':'score','optional':True}])+[
        {'port':'metadata','role':'metadata','media_kind':'metadata'}]


def qualified(catalog,caps,health):
    unavailable={'compose':False,'generate':False}
    if any(type(x) is not dict for x in (catalog,caps,health)) or health.get('healthy') is not True:
        return unavailable
    entries,routes=catalog.get('descriptors'),caps.get('capabilities')
    if any(type(x) is not list or len(x)>128 for x in (entries,routes)):
        return unavailable
    result=dict(unavailable); common=None; common_revision=None
    try:
        for operation,template in TEMPLATES.items():
            matching=[x for x in entries if type(x) is dict and x.get('id')==template]
            selected=[x for x in routes if type(x) is dict and x.get('id')==OPERATIONS[operation]]
            if len(matching)!=1 or len(selected)!=1: continue
            desc,route=matching[0],selected[0]
            limits=Limits.model_validate(desc.get('limits')).model_dump()
            policy=NativeYuE2Policy(max_duration=limits['maxDuration'],max_steps=limits['maxSteps'],
                approved_samplers=frozenset(limits['samplers']),approved_schedulers=frozenset(limits['schedulers']),approved_checkpoints={'catalog'})
            controls={**native_yue2_controls(policy),'status':'configured-contract','submittable':True}
            proof=desc.get('native_music')
            if type(proof) is not dict or set(proof)!={'profile','source_revision','profile_digest'} or proof.get('profile')!='yue2-comfy-v1' or proof.get('source_revision') not in NATIVE_YUE2_SOURCE_REVISIONS or type(proof.get('profile_digest')) is not str or not re.fullmatch(r'[a-f0-9]{64}',proof['profile_digest']): continue
            expected={'id':template,'kind':'native','metadata_schema_version':2,'schema_version':15,'version':1,
                'provider_id':'comfyui-music','capability_id':OPERATIONS[operation],'qualification':'configured-comfy-contract',
                'parameters':NativeYuE2Parameters.model_json_schema(),'input_roles':[],'output_roles':roles(operation),
                'readiness':{'status':'not-attested'},'controls':controls,'limits':limits}
            if not all(exact(desc.get(k),v) for k,v in expected.items()) or route.get('available') is not True or route.get('provider_id')!='comfyui-music' or route.get('runtime_id')!='comfyui' or not exact(route.get('workflow_templates'),[template]): continue
            identity={'limits':limits,'profile_digest':proof['profile_digest']}
            if common is not None and (common!=identity or common_revision!=proof['source_revision']): return unavailable
            common=identity;common_revision=proof['source_revision'];result[operation]=True
        return {**result,**(common or {})}
    except (ValueError,TypeError,KeyError):
        return unavailable


def checked_build(result,parameters,operation,profile_digest):
    expected=NativeYuE2Parameters.model_validate(parameters).model_dump()
    if type(result) is not dict or not exact(result.get('schema_version'),15) or result.get('template')!=TEMPLATES[operation] or result.get('profile_digest')!=profile_digest or not exact(result.get('parameters'),expected) or 'prompt' not in result or result['prompt'] is not None or type(result.get('workflow_id')) is not str or not re.fullmatch(r'[a-f0-9]{32}',result['workflow_id']):
        raise GatewayError('validation')
    return result['workflow_id']


def checked_outputs(outputs,operation,snapshot):
    compose=operation==OPERATIONS['compose']
    required={('metadata','metadata','metadata','application/json')}
    if not compose: required.add(('audio','audio','audio','audio/wav'))
    if compose or snapshot.get('parameters',{}).get('score_source')!='off':required.add(('score','score','score','text/vnd.abc'))
    actual=[]
    for output in outputs:
        if not output.role or output.role.get('index')!=0:raise GatewayError('validation')
        actual.append((output.role['port'],output.role['role'],output.media_kind,output.mime_type))
    if len(actual)!=len(required) or set(actual)!=required:raise GatewayError('validation')
