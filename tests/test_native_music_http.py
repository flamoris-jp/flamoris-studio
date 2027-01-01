"""Studio gateway -> authenticated Controller HTTP -> native ComfyUI fake."""
import base64
import hashlib
import io
import json
from contextlib import asynccontextmanager

import av
import httpx
import httpx2
import pytest
from starlette.applications import Starlette
from starlette.routing import Route
from flamoris_generation_controller.config import Settings
from flamoris_generation_controller.contracts import API_PATH
from flamoris_generation_controller.http_api import HTTPAPI
from flamoris_generation_controller.runtime import GenerationController
from flamoris_generation_controller.yue2_native import NativeMusicConfig,NativeMusicRecipe,NODES
from flamoris_generation_controller.yue2_native_parameters import NativeYuE2Parameters
from flamoris_generation_controller.yue2_native_comfy import PORTS,build_native_music_prompt,node_manifest
from flamoris_studio.gateway import GenerationGateway,GatewayError


@pytest.mark.asyncio
@pytest.mark.parametrize('operation,score_source',[('compose','generate'),('generate','generate'),('generate','provided'),('generate','off')])
@pytest.mark.parametrize('revision',['c21722a1c0b596629d055ac5f55490f42859ecdb','c194dd00cd42aa18d9dbf27d977bf6b85d9ea565'])
async def test_native_music_gateway_controller_complete_and_download(tmp_path,monkeypatch,operation,score_source,revision):
    root=tmp_path/'models'/'checkpoints';root.mkdir(parents=True);(root/'synthetic.safetensors').write_bytes(b'synthetic weights')
    cfg=NativeMusicConfig(source_revision=revision,checkpoint='synthetic.safetensors',checkpoint_sha256=hashlib.sha256(b'synthetic weights').hexdigest(),node_manifest='sha256:'+'0'*64)
    recipe=NativeMusicRecipe(template='music-native-generate',profile_digest=cfg.digest,parameters=NativeYuE2Parameters(style='synthetic'))
    graph=build_native_music_prompt(recipe,cfg,'a'*32);specs={}
    for node in graph.values():
        cls=node['class_type'];fields={}
        for name,value in node['inputs'].items():
            fields[name]=['*'] if cls=='PreviewAny' else [PORTS[graph[value[0]]['class_type']][value[1]]] if isinstance(value,list) else [[cfg.checkpoint]] if name=='ckpt_name' else [['full','melody']] if name=='mode' else [['dpm_2']] if name=='sampler_name' else [['sgm_uniform']] if name=='scheduler' else [{str:'STRING',int:'INT',float:'FLOAT'}[type(value)]]
        specs[cls]={'input':{'required':fields},'output':PORTS[cls],'output_node':cls in {'SaveAudio','PreviewAny'}}
    cfg=NativeMusicConfig.model_validate({**cfg.model_dump(),'node_manifest':node_manifest(specs)})
    configpath=tmp_path/'native.json';configpath.write_text(cfg.model_dump_json())
    audio=io.BytesIO()
    with av.open(audio,mode='w',format='flac') as container:
        stream=container.add_stream('flac',rate=48000,layout='stereo')
        for i in range(0,48000,1024):
            frame=av.AudioFrame(format='s16',layout='stereo',samples=min(1024,48000-i));frame.sample_rate=48000
            for plane in frame.planes:plane.update(bytes(plane.buffer_size))
            for packet in stream.encode(frame):container.mux(packet)
        for packet in stream.encode(None):container.mux(packet)
    state={'pending':[],'complete':False,'prompts':[]}
    abc='X:1\nK:C\nCDEF|'
    def provider(request):
        path=request.url.path
        if path.startswith('/object_info/'):
            cls=path.rsplit('/',1)[1];return httpx.Response(200,json={cls:specs[cls]})
        if path=='/queue':return httpx.Response(200,json={'queue_running':[],'queue_pending':state['pending']})
        if path=='/prompt':
            body=json.loads(request.content);state['prompts'].append(body);state['pending']=[[1,'prompt-native']]
            return httpx.Response(200,json={'prompt_id':'prompt-native','node_errors':{}})
        if path=='/history/prompt-native':
            if not state['complete']:return httpx.Response(200,json={})
            prompt=state['prompts'][-1];nodes=prompt['prompt'];outputs={}
            if '9' in nodes:outputs['9']={'text':[abc]}
            if '10' in nodes:outputs['10']={'text':['1.0']}
            if '8' in nodes:outputs['8']={'audio':[{'filename':prompt['client_id']+'_00001.flac','subfolder':'flamoris','type':'output'}]}
            return httpx.Response(200,json={'prompt-native':{'status':{'completed':True,'status_str':'success','messages':[]},'outputs':outputs}})
        if path=='/view':return httpx.Response(200,content=audio.getvalue())
        raise AssertionError(path)
    settings=Settings(model_root=tmp_path/'models',workflow_dir=tmp_path/'workflows',output_dir=tmp_path/'outputs',yue2_comfy_config=configpath,declared_comfy_nodes=list(NODES))
    controller=GenerationController(settings,transport=httpx.MockTransport(provider))
    token='synthetic-controller-credential-32chars'
    api=HTTPAPI(controller,token);app=Starlette(routes=[Route(API_PATH+'/{operation}',api.__call__,methods=['POST'])])
    gateway=GenerationGateway()
    @asynccontextmanager
    async def connection():
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app),base_url='http://controller.test'+API_PATH+'/',headers={'Authorization':'Bearer '+token}) as client:yield client
    monkeypatch.setattr(gateway,'_connection',connection);monkeypatch.setenv('STUDIO_MUSIC_NATIVE_ENABLED','true')
    try:
        discovered=await gateway.discover_native_music()
        assert discovered[operation] is True and discovered['profile_digest']==cfg.digest
        p=NativeYuE2Parameters(style='synthetic',score_source=score_source,abc=abc if score_source=='provided' else '').model_dump()
        workflow=await gateway.build_native_music(p,operation,discovered['profile_digest'])
        job=await gateway.submit(workflow)
        with pytest.raises(GatewayError):await gateway.submit(workflow)
        state.update(pending=[],complete=True)
        assert (await gateway.result(job['job_id']))['status']=='completed'
        assets=await gateway.assets(job['job_id'])
        assert len(assets)==(2 if operation=='compose' or score_source=='off' else 3)
        for asset in assets:
            receipt=await gateway.prepare_asset(asset['asset_id'])
            chunk=await gateway.read_asset(asset['asset_id'],receipt['sha256'],0,256*1024)
            data=base64.b64decode(chunk['data_base64'])
            assert hashlib.sha256(data).hexdigest()==receipt['sha256']
        assert len(state['prompts'])==1
    finally:await controller.close()
