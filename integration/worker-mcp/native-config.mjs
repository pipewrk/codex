// Internal adapter for an already authenticated, scoped native RPC client.
// Feature policy is selected by the trusted release authority, not MCP input.
export async function readFeatureConfig(rpc,configFile) {
  const read=await rpc('config/read',{includeLayers:true});
  const layers=read.layers?.filter(l=>l.name?.type==='user'&&l.name.file===configFile&&l.name.profile==null);
  if(layers?.length!==1||typeof layers[0].version!=='string'||!layers[0].version)
    throw Error('Native user config version unavailable');
  return {version:layers[0].version,local:layers[0].config?.features??{},effective:read.config?.features??{}};
}
export async function applyFeatureConfig(rpc,{configFile,features,expectedVersion,reloadUserConfig=false}) {
  if(typeof configFile!=='string'||!configFile.startsWith('/')||typeof expectedVersion!=='string'||!expectedVersion||
      typeof reloadUserConfig!=='boolean'||!features||typeof features!=='object'||Array.isArray(features)||
      !Object.entries(features).every(([k,v])=>/^[a-z][a-z0-9_]*$/.test(k)&&typeof v==='boolean'))
    throw Error('Invalid trusted feature policy');
  const before=await readFeatureConfig(rpc,configFile);
  if(before.version!==expectedVersion)throw Error('Native config version conflict');
  const policy=await rpc('configRequirements/read',{});
  if(!policy||!Object.hasOwn(policy,'requirements'))throw Error('Native requirements unavailable');
  const required=policy.requirements?.featureRequirements??{};
  if(Object.entries(features).some(([k,v])=>Object.hasOwn(required,k)&&required[k]!==v))
    throw Error('Feature policy conflicts with native managed requirements');
  const edits=Object.entries(features).filter(([k,v])=>before.local[k]!==v||before.effective[k]!==v)
    .map(([k,value])=>({keyPath:'features.'+k,value,mergeStrategy:'replace'}));
  let version=before.version;
  if(edits.length){
    const result=await rpc('config/batchWrite',{edits,filePath:configFile,expectedVersion,reloadUserConfig});
    if(result.status!=='ok'||result.filePath!==configFile||typeof result.version!=='string')
      throw Error('Native config write not accepted as effective; reconcile');
    version=result.version;
  }
  const after=await readFeatureConfig(rpc,configFile);
  if(after.version!==version||Object.entries(features).some(([k,v])=>after.local[k]!==v||after.effective[k]!==v))
    throw Error('Native effective config mismatch; reconcile');
  return {version,changed:edits.length};
}
