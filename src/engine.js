export function selectEngine({mode='sketchware',kind,preferred,complexity='simple'}) {
  const supported=['modern_app','canvas2d','gles3d'];
  const suggested=kind==='app'?'modern_app':kind==='2d'?'canvas2d':'gles3d';
  if (!['sketchware','auto'].includes(mode)) throw new Error('Invalid mode');
  if (!['app','2d','3d'].includes(kind)) throw new Error('Invalid kind');
  const engine=preferred||suggested;
  if (!supported.includes(engine)) throw new Error('Engine not integrated: '+engine);
  return {mode,engine,backend:'native-android',complexity,externalEngineRequired:complexity==='advanced'&&kind!=='app',note:'Starter only; implement gameplay and test before release'};
}
