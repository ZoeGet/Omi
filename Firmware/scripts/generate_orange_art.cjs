const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')

//  仅维护图案时运行，普通编译直接使用压缩字节 / Regenerate only when editing art, normal builds use the packed data
async function generate() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage()
    const art = await page.evaluate(() => {
      const c=document.createElement('canvas')
      c.width=428; c.height=142
      const g=c.getContext('2d')
      const fg='#fff7e7',bg='#000000',pi=Math.PI
      g.lineJoin='round'; g.lineCap='round'
      function rect(x,y,w,h,f,r=0,s,l=1){g.beginPath();g.roundRect(x,y,w,h,r);paint(f,s,l)}
      function paint(f,s,l){if(f){g.fillStyle=f;g.fill()}if(s){g.strokeStyle=s;g.lineWidth=l;g.stroke()}}
      function circ(x,y,r,f,s,l=1){g.beginPath();g.arc(x,y,r,0,pi*2);paint(f,s,l)}
      function path(d,f,s,l=1){let p=new Path2D(d);if(f){g.fillStyle=f;g.fill(p)}if(s){g.lineWidth=l;g.strokeStyle=s;g.stroke(p)}}
      function local(x,y,z,fn){g.save();g.translate(x,y);g.scale(z,z);fn();g.restore()}
      function icon(x,y,t,color,z=1){local(x,y,z,()=>{
       if(t){path('M-3 2V-7a3 3 0 0 1 6 0 V2a5.1 5.1 0 1 1 -6 0Z',null,color,1.7);path('M0 -4V5',null,color,2);circ(0,6,2.6,color)}
       else {path('M0 -10 Q3 -6 6 0 A7 7 0 1 1 -6 0 Q-3 -6 0 -10Z',null,color,1.8);path('M-3.7 3 Q-3.3 6 -1 6.4',null,color,1.6)}
      })}
      function face(x,y,z,fg,cheek=false){local(x,y,z,()=>{
       for(let s of [-1,1]){rect(s*15-3.5,-10,7,15,fg,3.5);if(cheek)rect(s*22-4,6,8,3,'#ffaca6',1.5)}
       path('M-5 8 Q0 15 5 8',null,fg,2.8)
      })}
      function star(x,y,r,color){
       local(x,y,r/10,()=>path('M0 -12 Q1 -1 10 0 Q1 1 0 12 Q-1 1 -10 0 Q-1 -1 0 -12',color))
      }
      function cat(cx,cy,z,pose='smile'){
       g.save();g.beginPath();g.roundRect(cx-98*z,cy-50*z,196*z,122*z,7*z);g.clip()
       const ink='#412322',fur='#ff9244',cream='#fff7db',pink='#ff9e81'
       local(cx,cy,z,()=>{
       g.rotate(-.036)
       path('M-74 60Q-79 35 -63 10L-63 -36Q-63 -47 -54 -41L-24 -19Q0 -25 22 -19L52 -41Q61 -47 62 -36L64 8Q79 31 73 65L73 101L-74 101Z',fur,ink,3.4)
       for(let side of [-1,1]){
        g.save();g.scale(side,1)
        path('M33 -15L55 -32L55 -1Z','#ffb591')
        path('M67 14Q51 16 54 20Q54 24 71 23M72 26Q56 29 58 32Q59 36 73 34','#c96029')
        g.restore()
       }
       path('M-59 70 Q-65 39 -42 35 Q-19 35 -10 15 Q0 -1 10 15 Q20 35 42 35 Q65 39 59 70 L59 101 H-59Z',cream)
       for(let x of [-14,0,14])path('M'+(x-4)+' -19q4 '+(x?25:37)+' 8 0','#c66126')
       for(let side of [-1,1]){
        g.save();g.scale(side,1)
        if(pose==='sleep')path('M17 24Q27 33 37 24',null,ink,4)
        else if(pose==='happy'||(pose==='smile'&&side===1))path('M17 27Q27 12 37 27',null,ink,4)
        else {circ(27,23,7,ink);circ(25,20,2.4,'white')}
        rect(31,34,14,7,pink,4)
        path('M48 32L78 27M48 38L77 43',null,ink,2.6)
        g.restore()
       }
       path('M-6 27Q0 25 6 27Q3 35 0 34Q-3 35 -6 27',ink)
       path('M-11 37Q-6 44 0 35Q6 44 11 37',null,ink,2.8)
       if(pose==='happy'||pose==='smile')path('M-6 40 Q0 57 6 40 Q0 37 -6 40','#f78673',ink,2.2)
       if(pose==='sleep'){path('M-95 -28h8l-8 8h8 M-85 -43h10l-10 11h10',null,fg,2.5)}
       })
       rect(cx-94*z,cy+61*z,190*z,11*z,cream,5*z,ink,3*z)
       for(let a of [-1,1])local(cx+41*a*z,cy+61*z,z,()=>{
        path('M-17 0Q-14 -17 -1 -15Q16 -16 17 0 Q18 9 10 9H-9Q-17 9 -17 0',cream,ink,3)
        path('M-5 8V3M5 8V3',null,ink,2)
       })
       g.restore()
      }
      function catBase(pose){
       rect(0,0,428,142,bg)
       circ(322,83,51,'#452511')
       if(pose!=='sleep'){star(240,53,7,'#fff8e5');star(225,69,4,'#fff8e5')};star(404,47,6,'#fff8e5')
       cat(322,71,.88,pose)
      }
      function smallCat(){
       local(27,15,.68,()=>{
       path('M-13 6L-14 -11L-5 -6Q0 -8 5 -6L14 -11L13 6Q12 16 0 16Q-12 16 -13 6','#ff953a','#412322',2)
       face(0,4,.48,'#412322')
       })
      }

      const result = {}
      function sprite(name,x,y,w,h,draw) {
        rect(0,0,428,142,bg)
        draw()
        const pixels=g.getImageData(x,y,w,h).data
        const rows=[]
        for(let j=0;j<h;j++){
          const row=[]
          for(let i=0;i<w;i++){
            const k=(j*w+i)*4
            const color=((pixels[k]&248)<<8)|((pixels[k+1]&252)<<3)|(pixels[k+2]>>3)
            if(row.length && row[row.length-1]===color) row[row.length-2]++
            else row.push(1,color)
          }
          rows.push(row)
        }
        result[name]={x,y,w,h,rows}
      }
      for(const pose of ['Smile','Look','Sleep','Happy'])
        sprite(pose,215,26,213,116,()=>catBase(pose.toLowerCase()))
      sprite('List',302,37,126,105,()=>{
        star(392,55,6,'#fff8ea')
        star(325,68,4,'#fff8ea')
        cat(362,91,.59,'smile')
      })
      sprite('Logo',14,4,26,24,smallCat)
      sprite('Thermo',16,107,24,28,()=>icon(28,121,true,'#ff9762',.95))
      sprite('Drop',122,107,23,28,()=>icon(133,121,false,'#75d5ff',.95))
      sprite('Wifi',293,5,25,21,()=>local(305,16,1,()=>{
        path('M-9 -3 Q0 -11 9 -3 M-6 0 Q0 -5 6 0 M-3 3 Q0 0 3 3',null,fg,2)
        circ(0,6,1.4,fg)
      }))
      return result
    })
    const header=['#pragma once','#include <cstdint>','',
      '//  由 generate_orange_art.cjs 生成，每行按长度和 RGB565 值编码 / Generated by generate_orange_art.cjs, row runs store length and RGB565',
      'namespace Omi { namespace Sprites {','struct Sprite { int x, y, width, height; const uint16_t* rows; };']
    const data=[], cache=new Map()
    for(const [name,{x,y,w,h,rows}] of Object.entries(art)){
      const indices=rows.map(row=>{
        const key=row.join(',')
        if(!cache.has(key)){
          cache.set(key,data.length)
          data.push(...row)
        }
        return cache.get(key)
      })
      header.push('constexpr uint16_t k'+name+'Rows[] = {')
      for(let i=0;i<indices.length;i+=16) header.push('  '+indices.slice(i,i+16).join(', ')+',')
      header.push('};','constexpr Sprite k'+name+' = {'+[x,y,w,h].join(', ')+', k'+name+'Rows};')
    }
    if(data.length>65535) throw new Error('Row index overflow')
    header.push('constexpr uint16_t kRuns[] = {')
    for(let i=0;i<data.length;i+=16) header.push('  '+data.slice(i,i+16).join(', ')+',')
    header.push('};','} }  //  橘子插图 / Omi::Sprites namespace','')
    fs.writeFileSync(path.resolve(__dirname,'../include/display/sprites.h'), header.join('\n'))
    console.log('RGB565 runs',data.length*2,'bytes')
  } finally { await browser.close() }
}
generate().catch(error=>{console.error(error); process.exitCode=1})
