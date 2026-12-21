import { memo } from 'react'

// A small axonometric illustration drawn in model coordinates. The three
// visible faces have fixed inks so that the cut edges stay distinct at 90px.
const stone=['#fffaf1','#ded4bf','#b9ac9b']
const oak=['#ddb190','#a96844','#834b35']
const clay=['#f19365','#be583c','#903626']
const felt=['#9aaa97','#596e60','#3c5047']
const carbon=['#5b5550','#3d3633','#292524']
const glass=['#d2dee0','#b1c6c8','#a1b4bb']
const linen=['#fff7e6','#ecdfc8','#c9bea9']
const point=(x:number,y:number,z:number)=>[125+x*.92-y*.78,62+x*.406+y*.481-z].join(',')
function block(x:number,y:number,z:number,w:number,d:number,h:number,ink=stone){
  const a=point(x,y,z+h),b=point(x+w,y,z+h),c=point(x+w,y+d,z+h),e=point(x,y+d,z+h)
  const f=point(x+w,y,z),g=point(x+w,y+d,z),k=point(x,y+d,z)
  return <g strokeLinejoin="round" strokeWidth=".42">
    <polygon points={[b,c,g,f].join(' ')} fill={ink[2]} stroke={ink[2]}/>
    <polygon points={[e,c,g,k].join(' ')} fill={ink[1]} stroke={ink[1]}/>
    <polygon points={[a,b,c,e].join(' ')} fill={ink[0]} stroke={ink[0]}/>
  </g>
}
const row=(count:number,draw:(i:number)=>React.ReactNode)=>Array.from({length:count},(_,i)=><g key={i}>{draw(i)}</g>)
function lounge(x:number,y:number){
  return <g>
    {block(x,y,.5,59,24,3,carbon)}
    {block(x,y,3,59,6,18,clay)}
    {block(x,y+3,3,5,21,12,clay)}
    {row(3,i=><>{block(x+5+i*16.5,y+5,3,16,19,7,clay)}{block(x+5+i*16.5,y+4,10,16,4,10,clay)}</>)}
    {block(x+54,y+2,3,5,22,12,clay)}
    {block(x+7,y+6,10,10,5,9,linen)}
    {block(x+15,y+32,0,31,16,1,carbon)}
    {block(x+19,y+34,1,23,11,7,oak)}
    {block(x+15,y+31,8,31,16,2,oak)}
    {block(x+24,y+34,10,10,7,1.5,linen)}
  </g>
}
function bed(x:number,y:number){
  return <g>
    {block(x,y,0,44,55,7,oak)}
    {block(x,y,7,44,4,18,oak)}
    {block(x,y+4,7,44,51,6,linen)}
    {row(2,i=>block(x+2+21*i,y+6,13,19,10,3,stone))}
    {block(x-1,y+19,10,46,36,5,felt)}
    {block(x-1,y+21,15,46,6,1,linen)}
    {block(x+47,y+1,0,12,12,14,oak)}
    {block(x+50,y+4,14,6,6,6,linen)}
  </g>
}
function table(x:number,y:number){
  return <g>
    {row(3,i=>block(x+i*18,y,0,11,12,16,carbon))}
    {row(2,i=>block(x+3+i*37,y+11,0,6,18,20,oak))}
    {block(x-2,y+7,20,52,26,2,oak)}
    {row(3,i=><>{block(x+i*18+2,y+10,22,7,7,.8,linen)}{block(x+i*18,y+28,0,11,12,12,carbon)}{block(x+i*18,y+38,12,11,2,7,felt)}</>)}
  </g>
}
export const SectionModel=memo(function SectionModel({kind}:{kind:string}){
  const floor=kind==='floor'
  const outdoor=kind==='terrasse'
  const h=floor?31:50
  const wet=['badezimmer','waesche'].includes(kind)
  return <svg className="section-model" viewBox="32 2 216 181" aria-hidden>
    <g className="model-slab">
      {block(0,0,-8,126,98,8,stone)}
      {row(14,i=>block(0,7*i,0,126,6.85,.7,wet?glass:['#ebcfa9','#ab876b','#cba77e']))}
      {block(19,32,1,84,53,.6,wet?stone:linen)}
    </g>
    <g className="model-walls">
      {block(0,0,0,126,4,outdoor?6:h)}
      {block(0,3,0,4,95,outdoor?6:h)}
      {!outdoor&&<>
        {block(8,3,6,55,2,h-10,carbon)}
        {row(3,i=>block(10+i*18,5,7,16,.5,h-13,glass))}
        {block(7,4,5,57,4,2,oak)}
        {row(14,i=>block(4,11+i*2,0,1.5,1.1,h-1,oak))}
        {block(5,48,h*.32,1,22,h*.45,carbon)}
        {block(6,49,h*.32+1,1,20,h*.45-2,linen)}
        {block(7,51,h*.32+4,1,9,h*.26,clay)}
      </>}
      {block(103,6,0,18,12,17,oak)}
      {row(5,i=>block(104+i*3.5,8,17,3,6,11+Math.sin(i*2.7)*6,felt))}
    </g>
    <g className="model-interior">
      {floor?<>{bed(70,8)}{block(64,2,0,4,63,h)}{block(66,63,0,29,4,h)}{block(117,63,0,9,4,h)}{lounge(6,13)}{table(70,53)}</>:
        kind==='schlafzimmer'?bed(34,12):
        kind==='kinderzimmer'?<>{bed(15,9)}{block(84,46,1,16,16,12,clay)}{block(92,54,13,9,9,10,felt)}</>:
        kind==='cafe'?<>{table(14,21)}{table(65,39)}</>:
        /esszimmer|terrasse/.test(kind)?table(38,28):
        kind==='waesche'?row(3,i=><>{block(19+i*25,16,1,24,24,29,stone)}{block(23+i*25,40,6,16,1,16,carbon)}{block(25+i*25,41,8,12,1,12,glass)}</>):
        kind==='badezimmer'?<>{block(17,12,0,70,29,18,stone)}{block(20,15,17,64,23,1.3,glass)}{block(92,30,0,15,33,23,oak)}</>:
        kind==='kueche'?<>{block(10,9,0,83,19,23,oak)}{block(9,8,23,85,21,2,stone)}{table(36,36)}</>:
        /buero|arbeit|salon/.test(kind)?row(kind==='buero'?2:1,i=>{
          const x=kind==='buero'?12+55*i:36
          return <>{block(x,22,1,46,20,19,oak)}{block(x-1,21,20,48,22,2,stone)}
            {block(x+11,25,22,23,3,14,carbon)}{block(x+12,28,23,21,1,12,kind==='beauty-salon'?glass:felt)}
            {block(x+13,45,1,19,16,12,felt)}{block(x+13,59,12,19,3,14,felt)}</>
        }):
        kind==='garage'?<>{block(43,11,0,39,73,13,carbon)}{block(44,23,13,37,42,12,glass)}{block(44,26,25,37,31,1,carbon)}</>:
        kind==='fitnessstudio'?row(3,i=><>{block(17+32*i,20,1,21,55,4,carbon)}{block(18+32*i,22,5,19,50,1,felt)}{block(18+32*i,21,5,19,5,20,carbon)}</>):
        kind==='heimkino'?<>{block(16,6,8,82,2,37,carbon)}{lounge(32,45)}</>:
        kind==='empfang'?<>{block(14,16,1,83,17,26,oak)}{block(12,14,27,87,20,2,carbon)}{block(78,55,1,24,21,10,clay)}</>:
        kind==='veranstaltungsraum'?<>{block(8,9,0,109,20,11,oak)}{row(3,i=>row(6,k=>block(12+k*17,34+i*18,1,13,13,11,clay)))}</>:
        /flur|schrank|geschaeft/.test(kind)?<>{row(4,i=>block(12+21*i,8,0,20,15,kind==='flur'?14:35,oak))}{block(21,51,0,55,19,12,carbon)}{kind==='geschaeft'&&row(3,i=>block(28+i*14,54,12,9,10,8,clay))}</>:lounge(33,21)}
      {block(5,80,0,13,13,14,oak)}
      {row(6,i=>block(5+i*2,82+3*Math.sin(i),14,3,5,10+Math.sin(i*4)*6,felt))}
      {block(122,38,0,4,60,8)}
      {block(0,94,0,79,4,8)}
    </g>
  </svg>
})
