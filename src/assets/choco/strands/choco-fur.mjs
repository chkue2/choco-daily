import * as THREE from 'three';

const vertexShader = /* glsl */ `
uniform highp isampler2D uPoints;
uniform highp sampler2D uStrands;
uniform int uTextureWidth;
uniform float uPositionUnit;
uniform float uRadiusUnit;
uniform float uRadiusScale;
uniform float uEdgePaddingPixels;
uniform float uBufferHeight;
uniform float uBlink;
uniform float uSleepFit;
uniform mat4 uBones[BONE_COUNT];
uniform vec3 uLightDirection;

out float vEdge;
out vec3 vPigment;
out vec3 vTangent;
out vec3 vView;
out vec3 vLight;
out float vAlong;
out float vPhysicalEdge;
flat out float vStrandRank;

ivec2 addressOf(int index) {
  return ivec2(index % uTextureWidth, index / uTextureWidth);
}

ivec4 pointAt(int start, int step) {
  return texelFetch(uPoints, addressOf(start + step), 0);
}

void main() {
  int step = gl_VertexID / 2;
  float side = float((gl_VertexID % 2) * 2 - 1);
  int first = gl_InstanceID * POINT_COUNT;
  int attributes = gl_InstanceID * 4;
  ivec4 indices = ivec4(texelFetch(uStrands, addressOf(attributes), 0));
  vec4 weights = texelFetch(uStrands, addressOf(attributes + 1), 0);
  vec4 pigment = texelFetch(uStrands, addressOf(attributes + 2), 0);
  vec4 fit = texelFetch(uStrands, addressOf(attributes + 3), 0);
  float morph = fit.w < 0.5 ? uBlink : (fit.w < 1.5 ? uSleepFit : 0.0);
  ivec4 point = pointAt(first, step);
  vec3 previous = vec3(pointAt(first, max(step - 1, 0)).xyz);
  vec3 next = vec3(pointAt(first, min(step + 1, POINT_COUNT - 1)).xyz);

  mat4 skin = uBones[indices.x] * weights.x + uBones[indices.y] * weights.y
            + uBones[indices.z] * weights.z + uBones[indices.w] * weights.w;
  mat4 worldToEyeSkin = viewMatrix * skin;
  vec3 viewPoint = (worldToEyeSkin * vec4((vec3(point.xyz) + fit.xyz * morph) * uPositionUnit, 1.0)).xyz;
  vec3 tangent = mat3(worldToEyeSkin) * (next - previous);
  tangent = length(tangent) > 0.00001 ? normalize(tangent) : vec3(0.0, 1.0, 0.0);
  vec3 eye = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-viewPoint);
  vec3 across = cross(tangent, eye);
  across = length(across) > 0.0001 ? normalize(across) : vec3(1.0, 0.0, 0.0);

  float along = float(step) / float(POINT_COUNT - 1);
  float scale = length(skin[0].xyz);
  vec4 clip = projectionMatrix * vec4(viewPoint, 1.0);
  float metersPerPixel = 2.0 * abs(clip.w) / max(abs(projectionMatrix[1][1]) * uBufferHeight, 1.0);
  float physicalHalfWidth = float(point.w) * uRadiusUnit * uRadiusScale * scale;
  // The extra raster width gives the pixel filter space without adding to the strand radius.
  float halfWidth = physicalHalfWidth + metersPerPixel * uEdgePaddingPixels;
  vPhysicalEdge = physicalHalfWidth / max(halfWidth, 1e-8);
  // Keep the cutoff stable for each strand from frame to frame.
  uint strandRank = uint(gl_InstanceID) * 2654435761u;
  vStrandRank = float(strandRank >> 8u) * (1.0 / 16777216.0);
  gl_Position = projectionMatrix * vec4(viewPoint + across * (side * halfWidth), 1.0);
  vEdge = side;
  vPigment = pigment.rgb;
  vTangent = tangent;
  vView = eye;
  vLight = normalize(mat3(viewMatrix) * uLightDirection);
  vAlong = along;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uKeyColor;
uniform vec3 uFillColor;
uniform bool uCoverage;
in float vEdge;
in vec3 vPigment;
in vec3 vTangent;
in vec3 vView;
in vec3 vLight;
in float vAlong;
in float vPhysicalEdge;
flat in float vStrandRank;
out vec4 furColor;
#define gl_FragColor furColor

void main() {
  // Integrate the strand's physical width across the footprint of this pixel.
  float halfPixel = max(0.5 * fwidth(vEdge), 0.0001);
  float left = max(vEdge - halfPixel, -vPhysicalEdge);
  float right = min(vEdge + halfPixel, vPhysicalEdge);
  float coverage = clamp((right - left) / (2.0 * halfPixel), 0.0, 1.0);
  if (coverage <= (uCoverage ? 0.0 : vStrandRank)) discard;

  vec3 t = normalize(vTangent);
  vec3 l = normalize(vLight);
  vec3 v = normalize(vView);
  vec3 h = normalize(l + v + vec3(0.00001));
  float tangentLight = dot(t, l);
  float tangentHalf = dot(t, h);
  float diffuse = sqrt(max(0.0, 1.0 - tangentLight * tangentLight));
  float sheen = pow(max(0.0, 1.0 - tangentHalf * tangentHalf), 9.0);
  float transmission = pow(max(0.0, dot(-l, v)), 2.0);
  float exposed = smoothstep(0.06, 0.90, vAlong);
  vec3 tint = vPigment * mix(0.70, 1.04, exposed);
  float tipLight = exposed * (0.12 * diffuse + 0.24 * transmission);
  vec3 light = tint * (uFillColor + uKeyColor * (0.52 * diffuse + tipLight))
             + sqrt(vPigment) * uKeyColor * (sheen * mix(0.04, 0.17, exposed));
  gl_FragColor = vec4(light, uCoverage ? coverage : 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

async function fetchAsset(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Choco fur asset returned ${response.status}: ${url}`);
  return response;
}

function textureSize(width, maxSize, texels) {
  const height = Math.ceil(texels / width);
  if (height > maxSize) throw new Error('Choco fur profile exceeds this GPU texture size');
  return height;
}

function dataTexture(array, width, height, format, type) {
  const texture = new THREE.DataTexture(array, width, height, format, type);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function unpack(buffer, profile, width, maxSize, jointCount) {
  const { strands, points, stride } = profile;
  const view = new DataView(buffer);
  const pointHeight = textureSize(width, maxSize, strands * points);
  const strandHeight = textureSize(width, maxSize, strands * 4);
  const pointData = new Int16Array(width * pointHeight * 4);
  const strandData = new Float32Array(width * strandHeight * 4);
  for (let strand = 0; strand < strands; strand++) {
    const start = strand * stride;
    const radiusStart = start + points * 6;
    for (let point = 0; point < points; point++) {
      const source = start + point * 6;
      const target = (strand * points + point) * 4;
      pointData[target] = view.getInt16(source, true);
      pointData[target + 1] = view.getInt16(source + 2, true);
      pointData[target + 2] = view.getInt16(source + 4, true);
      const radius = view.getUint16(radiusStart + point * 2, true);
      if (radius > 32767) throw new Error('Choco fur radius exceeds the signed GPU texture range');
      pointData[target + 3] = radius;
    }
    const source = start + points * 8;
    const target = strand * 16;
    let weightSum = 0;
    for (let slot = 0; slot < 4; slot++) {
      const joint = view.getUint8(source + slot);
      const weight = view.getUint8(source + 4 + slot);
      if (joint >= jointCount) throw new Error('Choco fur joint index is out of range');
      strandData[target + slot] = joint;
      strandData[target + 4 + slot] = weight / 255;
      weightSum += weight;
    }
    const region = view.getUint8(source + 11);
    if (weightSum !== 255 || region > 2) throw new Error('Choco fur strand data is invalid');
    for (let channel = 0; channel < 3; channel++) {
      strandData[target + 8 + channel] = view.getUint8(source + 8 + channel) / 255;
      strandData[target + 12 + channel] = view.getInt16(source + 12 + channel * 2, true);
    }
    strandData[target + 15] = region;
  }
  return {
    points: dataTexture(pointData, width, pointHeight, THREE.RGBAIntegerFormat, THREE.ShortType),
    strands: dataTexture(strandData, width, strandHeight, THREE.RGBAFormat, THREE.FloatType),
  };
}

function stripGeometry(points, strands) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points * 6), 3));
  const indices = [];
  for (let step = 0; step < points - 1; step++) {
    const a = step * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(indices);
  geometry.instanceCount = strands;
  return geometry;
}

function resolveBones(visual, names) {
  const carrier = visual.getObjectByName('Choco_Web_Body');
  if (!carrier?.isSkinnedMesh) throw new Error('Choco strand base: skinned body is missing');
  const { bones, boneInverses } = carrier.skeleton;
  // The manifest uses glTF names. GLTFLoader keeps those in userData.name
  // and gives animation tracks a sanitized name (Ear.L becomes EarL).
  const byName = new Map(bones.map((bone, index) => [bone.userData.name ?? bone.name, [bone, boneInverses[index]]]));
  return names.map(name => {
    if (!byName.has(name)) throw new Error(`Choco strand base: joint ${name} is missing`);
    return byName.get(name);
  });
}

function morphReader(visual, meshName, key) {
  const mesh = visual.getObjectByName(meshName);
  const index = mesh?.morphTargetDictionary?.[key];
  if (index === undefined) throw new Error(`Choco strand base: morph ${key} is missing on ${meshName}`);
  return () => mesh.morphTargetInfluences[index];
}

/**
 * Add source groom strands to an instance of choco-strand-base.glb.
 * renderer must be a Three.js WebGLRenderer (r170 import map).
 * lightDirection is a world-space THREE.Vector3 pointing toward the key light.
 */
export async function attachChocoFur(renderer, visual, {
  profile = 'balanced',
  manifestUrl = new URL('./choco-fur.json', import.meta.url),
  signal,
  onStage,
  density = 1,
  radiusScale = 1,
  minHalfPixels = 0.75,
  lightDirection = new THREE.Vector3(-0.35, 0.9, 0.65),
  keyColor = new THREE.Color(1.04, 1.0, 0.95),
  fillColor = new THREE.Color(0.73, 0.71, 0.68),
} = {}) {
  onStage?.('fur-setup');
  if (!renderer?.isWebGLRenderer || !renderer.capabilities.isWebGL2) {
    throw new Error('Choco fur requires the Three.js WebGL2 renderer');
  }
  if (visual.getObjectByName('Choco_Runtime_Strand_Fur')) {
    throw new Error('Choco fur is already attached to this GLB instance');
  }
  if (!Number.isFinite(density) || !Number.isFinite(radiusScale) || !Number.isFinite(minHalfPixels) ||
      radiusScale <= 0 || minHalfPixels < 0 || lightDirection.lengthSq() === 0) {
    throw new Error('Choco fur density, radius, or lighting options are invalid');
  }
  const url = new URL(manifestUrl, import.meta.url);
  onStage?.('fur-manifest');
  const manifest = await (await fetchAsset(url, signal)).json();
  const spec = manifest.profiles?.[profile];
  if (manifest.version !== 1 || !spec || manifest.joints?.length !== 33 ||
      !Number.isFinite(manifest.positionUnitM) || manifest.positionUnitM <= 0 ||
      !Number.isFinite(manifest.radiusUnitM) || manifest.radiusUnitM <= 0 ||
      !Number.isInteger(spec.strands) || spec.strands < 1 ||
      !Number.isInteger(spec.points) || spec.points < 2 || spec.points > 32 ||
      spec.stride !== spec.points * 8 + 18 || spec.bytes !== spec.stride * spec.strands) {
    throw new Error(`Unsupported Choco fur manifest or profile: ${profile}`);
  }
  onStage?.('fur-setup');
  const bonePairs = resolveBones(visual, manifest.joints);
  const readBlink = morphReader(visual, 'Choco_Web_Head', 'Blink');
  const readSleep = morphReader(visual, 'Choco_Web_Body', 'SleepCurlBodyFit');
  onStage?.('fur-binary');
  const buffer = await (await fetchAsset(new URL(spec.file, url), signal)).arrayBuffer();
  if (buffer.byteLength !== spec.bytes) throw new Error('Choco fur profile size does not match its manifest');
  if (signal?.aborted) throw signal.reason;
  if (visual.getObjectByName('Choco_Runtime_Strand_Fur')) {
    throw new Error('Choco fur is already attached to this GLB instance');
  }
  onStage?.('fur-setup');
  const maxSize = renderer.capabilities.maxTextureSize;
  const width = Math.min(1024, maxSize);
  const textures = unpack(buffer, spec, width, maxSize, bonePairs.length);
  const geometry = stripGeometry(spec.points, spec.strands);
  const multisampled = renderer.getContext().getContextAttributes()?.antialias === true;
  const matrices = bonePairs.map(() => new THREE.Matrix4());
  const uniforms = {
    uPoints: { value: textures.points },
    uStrands: { value: textures.strands },
    uTextureWidth: { value: width },
    uPositionUnit: { value: manifest.positionUnitM },
    uRadiusUnit: { value: manifest.radiusUnitM },
    uRadiusScale: { value: radiusScale },
    uEdgePaddingPixels: { value: minHalfPixels },
    uBufferHeight: { value: 1 },
    uBones: { value: matrices },
    uBlink: { value: 0 },
    uSleepFit: { value: 0 },
    uLightDirection: { value: lightDirection.clone().normalize() },
    uKeyColor: { value: keyColor.clone() },
    uFillColor: { value: fillColor.clone() },
    uCoverage: { value: multisampled },
  };
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines: { BONE_COUNT: bonePairs.length, POINT_COUNT: spec.points },
    uniforms, vertexShader, fragmentShader,
    side: THREE.DoubleSide,
    alphaToCoverage: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Choco_Runtime_Strand_Fur';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  const bufferSize = new THREE.Vector2();
  mesh.onBeforeRender = activeRenderer => {
    // Three updates the bone hierarchy before onBeforeRender with its normal scene update.
    for (let index = 0; index < bonePairs.length; index++) {
      const [bone, inverse] = bonePairs[index];
      matrices[index].multiplyMatrices(bone.matrixWorld, inverse);
    }
    const target = activeRenderer.getRenderTarget();
    uniforms.uBufferHeight.value = target
      ? target.viewport.w
      : activeRenderer.getDrawingBufferSize(bufferSize).y;
    uniforms.uCoverage.value = target ? target.samples > 0 : multisampled;
    uniforms.uBlink.value = readBlink();
    uniforms.uSleepFit.value = readSleep();
    material.uniformsNeedUpdate = true;
  };
  const setDensity = value => {
    if (!Number.isFinite(value)) throw new TypeError('Choco fur density must be a number');
    geometry.instanceCount = Math.round(THREE.MathUtils.clamp(value, 0, 1) * spec.strands);
    mesh.visible = geometry.instanceCount > 0;
  };
  setDensity(density);
  visual.add(mesh);
  return {
    mesh, profile, maxStrands: spec.strands, setDensity,
    setLighting({ direction, key, fill }) {
      if (direction && direction.lengthSq() > 0) uniforms.uLightDirection.value.copy(direction).normalize();
      if (key) uniforms.uKeyColor.value.copy(key);
      if (fill) uniforms.uFillColor.value.copy(fill);
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      textures.points.dispose();
      textures.strands.dispose();
    },
  };
}
