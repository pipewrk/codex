import {createWorkerProgress} from './worker-progress.mjs';
import {createFederatedProjects,estateRepositoryPolicy} from './federated-projects.mjs';
import {createMemberChat,memberChatNames} from './member-chat.mjs';
import {readNativeContext} from './native-context-reader.mjs';
import {operations} from './operations.mjs';
// Per-member broker with a separate Unix identity. Inherited listener from
// systemd socket activation; no shared access to either private native socket.
import {userInfo} from 'node:os';
import {join} from 'node:path';
import {createNativeWorker,openOwnRpc,defaultNativeExecutionProfile,readProjectKey} from './native-worker.mjs';
import {createMemberHookObserver} from './member-hook-observer.mjs';
import {openMemberTurnReports} from './member-turn-reports.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {createPocketIdAuthenticator} from './pocket-id-auth.mjs';
import {createIdentityPolicyView,memberForUser} from './identity-policy.mjs';
import {createRuntimeTools,readOwnRuntime} from './runtime-status.mjs';
import {readRuntimeInventory} from './runtime-inventory.mjs';
import {createDirectMemberWork,createMemberReceiptStore} from './member-work.mjs';
import {createMemberActivity,memberActivityNames} from './member-activity.mjs';
import {createMemberSessionRunner,runnerNativeOps} from './member-session-runner.mjs';
import {createCollaborationHandler} from './workforce-collaboration-ipc.mjs';
import {createCommunicationsHandler} from './communications-inbox.mjs';
import {memberCommunicationsValidation} from './communications-validation.mjs';
const authority=createIdentityPolicyView(),{policy}=authority;
const {resource,issuer,scopes}=policy;
const user=userInfo();
const member=memberForUser(policy,user);
if(!member||user.uid===0)throw Error('unbound runtime');
const {subject}=member;
const isCurrent=()=>authority.isCurrent()&&memberForUser(policy,user)?.subject===subject;
const federation=policy.federationPolicy?createFederatedProjects({readPolicy:()=>estateRepositoryPolicy(policy.federationPolicy,issuer),readKey:readProjectKey}):null;
const workerFactory=options=>createNativeWorker({...options,federation});
if(process.argv[2]==='--probe') {
  console.log(JSON.stringify(await readOwnRuntime()));
}else{
  const verify=createPocketIdAuthenticator({policy,isCurrent,reportUnavailable:true});
  const authenticate=async(token,context)=>{const c=await verify(token,context);return c?.subject===subject&&(!process.env.CODEX_MEMBER_PEER||!c.runner)?c:null};
  const runtime=createRuntimeTools({subject,readInventory:readRuntimeInventory,mayReadInventory:caller=>isCurrent()&&policy.inventoryReaders.includes(caller.subject)});
  const store=process.env.STATE_DIRECTORY?createMemberReceiptStore(process.env.STATE_DIRECTORY):null;
  let hookObserver=null,turnReports=null;
  if(store&&!process.env.CODEX_MEMBER_PEER)try{
    turnReports=await openMemberTurnReports({directory:process.env.STATE_DIRECTORY,issuer,subject,
      hostId:process.env.CODEX_INFRASTRUCTURE_ID??'atlas',isCurrent});
  }catch(e){if(e.code!=='ENOENT')console.warn('Worker turn Events binding unavailable')}
  if(store)try{
    hookObserver=await createMemberHookObserver({directory:join(process.env.STATE_DIRECTORY,'native-hook-hints'),store,worker:workerFactory({withRpc:openOwnRpc({respondToApprovals:false})}),issuer,subject,isCurrent,turnReports,onError:message=>console.warn(message)});
    console.log('Native hook observer ready');
  }catch(e){if(e.code!=='ENOENT')console.warn('Native hook observer unavailable')}
  if(hookObserver&&!process.env.CODEX_MEMBER_PEER)try{
    await createWorkerProgress({directory:process.env.STATE_DIRECTORY,issuer,subject,store,observer:hookObserver,
      worker:workerFactory({withRpc:openOwnRpc({respondToApprovals:false})}),isCurrent,onError:message=>console.warn(message)});
    console.log('Owner worker progress ready');
  }catch(e){if(e.code!=='ENOENT')console.warn('Owner worker progress unavailable')}
  const nativePermissionProfile=process.env.CODEX_MEMBER_EXECUTION_PROFILE??(federation?':danger-full-access':defaultNativeExecutionProfile);
  const work=store?createDirectMemberWork({issuer,subject,memberName:member.username,isCurrent,store,hookObserver,nativePermissionProfile,worker:workerFactory({nativePermissionProfile,onTurnCompleted:frame=>hookObserver?.observeCompletion(frame)})}):null;
  console.log('Native member execution profile: '+nativePermissionProfile);
  const runner=process.env.STATE_DIRECTORY?createMemberSessionRunner({issuer,subject,memberName:member.username,directory:process.env.STATE_DIRECTORY,nativePermissionProfile,isCurrent,workerFactory}):null;
  const activity=process.env.STATE_DIRECTORY?createMemberActivity({issuer,subject,memberName:member.username,store:createMemberReceiptStore(process.env.STATE_DIRECTORY),isCurrent:()=>isCurrent()}):null;
  const chat=store?createMemberChat({subject,directory:process.env.STATE_DIRECTORY,isCurrent}):null;
  const tools={
    async listTools(caller){if(caller.runner)return {tools:[]};return {tools:[...(await runtime.listTools(caller)).tools,...(work?(await work.listTools(caller)).tools:[]),...(activity?(await activity.listTools(caller)).tools:[]),...(chat?(await chat.listTools(caller)).tools:[])]}},
    async callTool(caller,request){
      if(caller.runner||runnerNativeOps.has(request.name))return runner&&caller.runner&&runnerNativeOps.has(request.name)?runner.callTool(caller,request):{structuredContent:{status:'not_authorised'},content:[{type:'text',text:'Not authorised'}],isError:true};
      if(memberChatNames.has(request.name))return chat?chat.callTool(caller,request):{structuredContent:{status:'native_chat_unavailable'},isError:true};
      if(memberActivityNames.has(request.name))return activity?activity.callTool(caller,request):{structuredContent:{status:'not_authorised'},isError:true};
      const result=await (work&&['member_projects','member_capabilities','member_project_context','member_commission','member_resume','member_result'].includes(request.name)?work.callTool(caller,request):runtime.callTool(caller,request));
      // Service governance is read under this member's own Unix identity, not
      // from ingress or another worker. Never append to unauthorised results.
      if(!process.env.CODEX_MEMBER_PEER&&!result.isError&&['runtime_status','member_projects'].includes(request.name)&&isCurrent()){
        const estateContext=await readNativeContext({root:'/srv/atlas-estate',authority:'atlas-estate'});
        return {...result,structuredContent:{...result.structuredContent,estateContext},content:[...(result.content??[]),{type:'text',text:JSON.stringify({estateContext})}]};
      }
      return result;}
  };
  const peer=process.env.CODEX_MEMBER_PEER;
  const collaboration=!peer&&store?createCollaborationHandler({issuer,subject,memberName:member.username,store,isCurrent,nativePermissionProfile,workerFactory,authenticate:token=>verify(token,{resource,issuer,scopes})}):undefined;
  const communications=!peer&&store?createCommunicationsHandler({issuer,subject,directory:process.env.STATE_DIRECTORY,isCurrent}):null;
  const hostId=process.env.CODEX_INFRASTRUCTURE_ID??(peer?null:'atlas');
  const validation=hostId&&store?memberCommunicationsValidation({policy,member,peer,hostId,isCurrent}):null;
  const privateHandler=collaboration||communications||validation?async(req,res)=>
    (await validation?.(req,res))||(await communications?.(req,res))||(await collaboration?.(req,res)):undefined;
  const server=createWorkerMcpHttp({resource,issuer,scopes,authenticate,tools,maxRequestBytes:1024*1024,privateHandler,
    validateRequest:peer?req=>req.socket.remoteAddress!==peer&&req.socket.remoteAddress!=='::ffff:'+peer?{status:403,error:'peer_not_authorised'}:undefined:undefined});
  if(Number(process.env.LISTEN_FDS)!==1||Number(process.env.LISTEN_PID)!==process.pid)throw Error('systemd socket required');
  server.requestTimeout=operations.requestTimeoutMs;
  server.headersTimeout=operations.headersTimeoutMs;
  server.listen({fd:3},()=>console.log('Codex member MCP ready'));
}
