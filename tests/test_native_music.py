"""Matched native Music discovery, owner-scoped admission and replay fences."""
import copy
import uuid
from types import SimpleNamespace
import pytest
from flamoris_generation_controller.yue2_native import NativeMusicConfig,native_music_descriptor
from flamoris_generation_controller.yue2_native_parameters import NativeYuE2Parameters
from flamoris_studio.native_music_contract import qualified,checked_build,checked_outputs
from flamoris_studio.gateway import GatewayError
from test_studio import clients,register


REVISIONS = ('c21722a1c0b596629d055ac5f55490f42859ecdb','c194dd00cd42aa18d9dbf27d977bf6b85d9ea565')


def contract(revision=REVISIONS[0]):
    config=NativeMusicConfig(source_revision=revision,checkpoint='synthetic.safetensors',checkpoint_sha256='a'*64,node_manifest='sha256:'+'b'*64)
    descriptors=[native_music_descriptor(config,t) for t in ('music-compose','music-native-generate')]
    caps={'capabilities':[{'id':d['capability_id'],'provider_id':'comfyui-music','runtime_id':'comfyui','workflow_templates':[d['id']],'available':True} for d in descriptors]}
    return config,{'descriptors':descriptors},caps


@pytest.mark.parametrize('revision',REVISIONS)
def test_matched_native_music_contract_and_manifest_tampering(revision):
    config,catalog,caps=contract(revision);health={'healthy':True}
    checked=qualified(catalog,caps,health)
    assert checked['compose'] is checked['generate'] is True and checked['profile_digest']==config.digest
    for name,value in [('schema_version',5),('provider_id','yue2'),('parameters',{}),('controls',{}),('readiness',{'status':'passed'})]:
        changed=copy.deepcopy(catalog)
        for entry in changed['descriptors']:entry[name]=value
        assert qualified(changed,caps,health)=={'compose':False,'generate':False}
    for invalid in ('0'*40,revision[:12],revision.upper(),[],None):
        changed=copy.deepcopy(catalog)
        for entry in changed['descriptors']:entry['native_music']['source_revision']=invalid
        assert qualified(changed,caps,health)=={'compose':False,'generate':False}
    mixed=copy.deepcopy(catalog)
    mixed['descriptors'][1]['native_music']['source_revision']=next(r for r in REVISIONS if r!=revision)
    assert qualified(mixed,caps,health)=={'compose':False,'generate':False}
    duplicate=copy.deepcopy(catalog);duplicate['descriptors']*=2
    assert qualified(duplicate,caps,health)=={'compose':False,'generate':False}


def test_native_build_and_dynamic_result_roles_match_score_mode():
    config,_catalog,_caps=contract();p=NativeYuE2Parameters(style='synthetic').model_dump()
    result={'schema_version':15,'template':'music-native-generate','profile_digest':config.digest,'parameters':p,'workflow_id':'c'*32,'prompt':None}
    assert checked_build(result,p,'generate',config.digest)=='c'*32
    with pytest.raises(GatewayError):checked_build({**result,'profile_digest':'0'*64},p,'generate',config.digest)
    def output(role,kind,mime):return SimpleNamespace(role={'port':role,'role':role,'index':0},media_kind=kind,mime_type=mime)
    score=output('score','score','text/vnd.abc');audio=output('audio','audio','audio/wav');meta=output('metadata','metadata','application/json')
    checked_outputs([score,meta],'music.compose',{'parameters':p})
    checked_outputs([audio,score,meta],'music.native.generate',{'parameters':p})
    checked_outputs([audio,meta],'music.native.generate',{'parameters':{**p,'score_source':'off'}})
    for outputs in ([audio,meta],[audio,score,score,meta]):
        with pytest.raises(GatewayError):checked_outputs(outputs,'music.native.generate',{'parameters':p})


def setup_native(clients,monkeypatch):
    a,b,gateway,factory=clients;csrf=register(a,'native-owner@example.test');register(b,'native-other@example.test')
    monkeypatch.setenv('STUDIO_MUSIC_NATIVE_ENABLED','true')
    config,catalog,caps=contract();availability=qualified(catalog,caps,{'healthy':True});builds=[];submissions=[]
    async def discover():return availability
    async def build(parameters,operation,profile_digest):
        builds.append((parameters,operation,profile_digest));return 'a'*32
    async def submit(workflow):
        submissions.append(workflow);return {'job_id':'b'*32,'workflow_id':workflow,'operation':'music.native.generate','status':'queued'}
    gateway.discover_native_music=discover;gateway.build_native_music=build;gateway.submit=submit
    return a,b,gateway,factory,csrf,builds,submissions


def test_native_two_accounts_csrf_replay_and_changed_payload(clients,monkeypatch):
    a,b,gateway,factory,csrf,builds,submissions=setup_native(clients,monkeypatch)
    body={'requestId':str(uuid.uuid4()),'operation':'generate','parameters':{'style':'synthetic'}}
    assert a.post('/api/generation/music/native/jobs',json=body).status_code==403
    result=a.post('/api/generation/music/native/jobs',json=body,headers={'X-CSRF-TOKEN':csrf})
    assert result.status_code==201,result.text
    assert result.json()['operation']=='music.native.generate'
    assert a.post('/api/generation/music/native/jobs',json=body,headers={'X-CSRF-TOKEN':csrf}).json()==result.json()
    assert len(builds)==len(submissions)==1
    changed={**body,'parameters':{'style':'changed'}}
    assert a.post('/api/generation/music/native/jobs',json=changed,headers={'X-CSRF-TOKEN':csrf}).status_code==409
    assert b.get('/api/generation/music/native/requests/'+body['requestId']).status_code==404
    assert b.get('/api/executions/'+result.json()['id']).status_code==404


def test_native_unknown_receipt_is_not_replayed(clients,monkeypatch):
    a,b,gateway,factory,csrf,builds,submissions=setup_native(clients,monkeypatch)
    async def uncertain(workflow):submissions.append(workflow);raise GatewayError('upstream_failure')
    gateway.submit=uncertain
    body={'requestId':str(uuid.uuid4()),'operation':'generate','parameters':{'style':'synthetic'}}
    first=a.post('/api/generation/music/native/jobs',json=body,headers={'X-CSRF-TOKEN':csrf})
    assert first.status_code==201 and first.json()['state']=='submission_unknown'
    again=a.post('/api/generation/music/native/jobs',json=body,headers={'X-CSRF-TOKEN':csrf})
    assert again.json()==first.json() and len(submissions)==1


def test_native_profile_change_after_build_prevents_submit(clients,monkeypatch):
    a,b,gateway,factory,csrf,builds,submissions=setup_native(clients,monkeypatch)
    original=gateway.discover_native_music;calls=[]
    async def changing():
        value=dict(await original());calls.append(1)
        if len(calls)>1:value['profile_digest']='f'*64
        return value
    gateway.discover_native_music=changing
    body={'requestId':str(uuid.uuid4()),'operation':'generate','parameters':{'style':'synthetic'}}
    assert a.post('/api/generation/music/native/jobs',json=body,headers={'X-CSRF-TOKEN':csrf}).status_code==409
    assert not submissions
