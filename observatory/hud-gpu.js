"use strict";
(function(){
 const positions=[[0,.69],[-.7,.15],[0,.15],[.7,.15],[-.37,-.63],[.37,-.63]],edges=[0,1,0,2,0,3,1,4,2,4,2,5,3,5];
 function create(canvas){
  let gl=null,program=null,buffer=null,mode="FALLBACK";
  function init(){try{
   gl=canvas.getContext("webgl",{alpha:true,antialias:true});if(!gl)return;
   const shader=(kind,source)=>{const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error("shader");return s};
   const v=shader(gl.VERTEX_SHADER,"attribute vec2 p; attribute vec3 c; varying vec3 tint; uniform float size; void main(){gl_Position=vec4(p,0.0,1.0);gl_PointSize=size;tint=c;}");
   const f=shader(gl.FRAGMENT_SHADER,"precision mediump float; varying vec3 tint; uniform bool dots; void main(){if(dots && distance(gl_PointCoord,vec2(.5))>.5)discard;gl_FragColor=vec4(tint,1.0);}");
   program=gl.createProgram();gl.attachShader(program,v);gl.attachShader(program,f);gl.linkProgram(program);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("link");buffer=gl.createBuffer();mode="WEBGL";
  }catch{mode="FALLBACK"}}
  init();canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();mode="FALLBACK";canvas.hidden=true;canvas.dispatchEvent(new Event("hud-graph-lost"))});canvas.addEventListener("webglcontextrestored",init);
  function draw(h){
   if(!gl||!program||mode!=="WEBGL")return false;
   try{
    const colors=[[.92,.75,.38],...Array.from({length:3},(_,i)=>i<h.voters?[.53,.85,.65]:[.35,.39,.44]),...Array.from({length:2},(_,i)=>i<h.reserves?[.92,.75,.38]:[.35,.39,.44])];
    gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    const p=gl.getAttribLocation(program,"p"),c=gl.getAttribLocation(program,"c");gl.enableVertexAttribArray(p);gl.enableVertexAttribArray(c);gl.vertexAttribPointer(p,2,gl.FLOAT,false,20,0);gl.vertexAttribPointer(c,3,gl.FLOAT,false,20,8);
    const vertices=(indices,dots)=>{gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(indices.flatMap(i=>[...positions[i],...(dots?colors[i]:[.32,.29,.20])])),gl.DYNAMIC_DRAW);gl.uniform1i(gl.getUniformLocation(program,"dots"),dots?1:0);gl.uniform1f(gl.getUniformLocation(program,"size"),dots?14:1);gl.drawArrays(dots?gl.POINTS:gl.LINES,0,indices.length)};
    vertices(edges,false);vertices([0,1,2,3,4,5],true);return true;
   }catch{mode="FALLBACK";return false}
  }
  return {draw,status:()=>mode};
 }
 window.MavHudGpu=Object.freeze({create});
})();
