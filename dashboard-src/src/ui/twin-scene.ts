import * as T from "three";

export function disposeObject(root: T.Object3D) {
  const materials = new Set<T.Material>();
  const textures = new Set<T.Texture>();
  const images = new Set<ImageBitmap>();
  const geometries = new Set<T.BufferGeometry>();
  root.traverse(object => {
    const mesh = object as T.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value);
    }
  });
  geometries.forEach(geo => geo.dispose());
  materials.forEach(material => material.dispose());
  textures.forEach(texture => {
    const image: unknown = texture.source.data;
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) images.add(image);
    texture.dispose();
  });
  images.forEach(image => image.close());
}

export function sentinel(): T.Group {
  const figure = new T.Group();
  const armor = new T.MeshStandardMaterial({ color:0x101b2c, metalness:.76, roughness:.47, emissive:0x062831, emissiveIntensity:.75, flatShading:true });
  const rim = new T.LineBasicMaterial({ color:0x42ebff, transparent:true, opacity:.47 });
  const amber = new T.MeshStandardMaterial({ color:0xffbc28, emissive:0xf39000, emissiveIntensity:1.55, metalness:.42 });
  const gold = new T.MeshStandardMaterial({ color:0xb97413, metalness:.7, roughness:.4, emissive:0x422200 });
  const wing = new T.MeshBasicMaterial({ color:0x49e7ff, transparent:true, opacity:.16, side:T.DoubleSide, depthWrite:false });
  function mesh(geo: T.BufferGeometry, material: T.Material, x=0, y=0, z=0, outline=false) {
    const part = new T.Mesh(geo,material);
    part.position.set(x,y,z);
    if (outline) part.add(new T.LineSegments(new T.EdgesGeometry(geo,26),rim));
    figure.add(part);
    return part;
  }
  function shell(x:number,y:number,z:number,sx:number,sy:number,sz:number, mat:T.Material=armor) {
    const g=new T.IcosahedronGeometry(1,1);
    g.scale(sx,sy,sz);
    return mesh(g,mat,x,y,z,true);
  }
  function limb(a:T.Vector3,b:T.Vector3,r1:number,r2:number,mat:T.Material=armor) {
    const middle=a.clone().add(b).multiplyScalar(.5);
    const part=mesh(new T.CylinderGeometry(r2,r1,a.distanceTo(b),6),mat,middle.x,middle.y,middle.z,true);
    part.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.clone().sub(a).normalize());
  }
  shell(0,1.35,0,.24,.28,.21);
  shell(0,.92,0,.405,.33,.23);
  shell(0,.56,-.1,.24,.25,.21,gold);
  shell(0,.67,-.27,.25,.31,.35);
  for (const dir of [-1,1]) {
    const eye=shell(dir*.106,1.38,.18,.104,.052,.043,amber);
    eye.rotation.z=dir*.25;
    limb(new T.Vector3(dir*.09,1.51,0),new T.Vector3(dir*.25,1.8,-.04),.024,.012,gold);
    shell(dir*.25,1.8,-.04,.023,.023,.023,amber);
    shell(dir*.42,1.04,0,.15,.15,.16,gold);
    const shoulder=new T.Vector3(dir*.44,1.02,0), elbow=new T.Vector3(dir*.6,.71,.04), hand=new T.Vector3(dir*.65,.47,.12);
    limb(shoulder,elbow,.097,.083);
    limb(elbow,hand,.105,.061,gold);
    shell(hand.x,hand.y,hand.z,.072,.089,.078);
    const hip=new T.Vector3(dir*.14,.55,0), knee=new T.Vector3(dir*.239,.22,.025), foot=new T.Vector3(dir*.286,-.13,.09);
    limb(hip,knee,.132,.093);
    shell(knee.x,knee.y,knee.z,.128,.1,.11,gold);
    limb(knee,foot,.106,.066);
    shell(foot.x,foot.y,foot.z+.053,.1,.059,.14);
    for(const scale of [1,.75]) {
      const shape=new T.Shape();
      shape.moveTo(0,0);
      shape.lineTo(dir*.28,.39);
      shape.lineTo(dir*1.04*scale,.63*scale);
      shape.lineTo(dir*.83*scale,.11*scale);
      shape.lineTo(dir*.22,-.11);
      shape.closePath();
      const p=mesh(new T.ShapeGeometry(shape),wing,dir*.14,scale===1?.96:.71,-.25,true);
      p.rotation.y=dir*.32;
      const veins=new T.BufferGeometry().setFromPoints([
        new T.Vector3(0,0,.005),new T.Vector3(dir*.86*scale,.28*scale,.005),
        new T.Vector3(dir*.23,.08,.005),new T.Vector3(dir*.69*scale,.49*scale,.005),
      ]);
      p.add(new T.LineSegments(veins,rim));
    }
  }
  mesh(new T.OctahedronGeometry(.15),amber,0,.93,.221).scale.set(.8,1,.43);
  return figure;
}
