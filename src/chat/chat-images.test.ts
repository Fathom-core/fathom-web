// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest'
import {prepareImage} from './chat-images'
import {stageAttachments} from './voice-attachments'

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
function rasterCanvas(){
  vi.stubGlobal('createImageBitmap',vi.fn(async()=>({width:64,height:48,close:vi.fn()})))
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=> 'blob:local-image')})
  Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()})
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({fillRect:vi.fn(),drawImage:vi.fn()} as never)
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/AA==')
}

it('stages and decodes a raster file without a MIME type, as mobile pickers may return',async()=>{
  rasterCanvas()
  for(const mime of ['', 'application/octet-stream']){
    const file=new File(['synthetic'],'mobile.PNG',{type:mime})
    const staged=stageAttachments([file],3,true)
    expect(staged.errors).toEqual([])
    expect(staged.accepted[0].type).toBe('image/png')
    expect(await prepareImage(staged.accepted[0])).toMatchObject({name:'mobile.PNG',type:'image/jpeg'})
    expect(vi.mocked(createImageBitmap).mock.lastCall![0]).toMatchObject({type:'image/png'})
  }
})

it('does not treat unsupported SVG or explicitly non-image files as raster images',()=>{
  rasterCanvas()
  expect(stageAttachments([new File(['<svg/>'],'unsafe.svg',{type:'image/svg+xml'}),new File(['text'],'spoof.png',{type:'text/plain'})],3,true).accepted).toHaveLength(0)
})

it('uses local HTML image decoding on mobile when ImageBitmap is unavailable',async()=>{
  rasterCanvas()
  vi.stubGlobal('createImageBitmap',undefined)
  vi.stubGlobal('Image',class {
    naturalWidth=64
    naturalHeight=48
    onload=()=>{}
    onerror=()=>{}
    set src(_value:string){queueMicrotask(()=>this.onload())}
  })
  const fixture=stageAttachments([new File(['synthetic'],'mobile.avif',{type:'image/avif'})],3,true).accepted[0]
  expect(await prepareImage(fixture)).toMatchObject({type:'image/jpeg'})
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-image')
})
