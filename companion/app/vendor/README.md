# 3D libraries

`stage.bundle.js` is three.js 0.188.0, @pixiv/three-vrm 3.7.0 and
@pixiv/three-vrm-animation 3.7.0 from npm (all MIT), bundled into one file so the
page works without any web service. To rebuild it, save this as `entry.js`:

```js
export * as THREE from 'three';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
export { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '@pixiv/three-vrm-animation';
```

```
npm install three@0.188.0 @pixiv/three-vrm@3.7.0 @pixiv/three-vrm-animation@3.7.0 esbuild@0.28.2
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=eof --outfile=stage.bundle.js
```
