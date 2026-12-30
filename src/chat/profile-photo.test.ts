// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest'
import {prepareProfilePhoto} from './profile-photo'

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})

function cameraFile(width=1024,height=768) {
  const bytes=new Uint8Array(256*1024)
  // Header with SOF dimensions; decoding is mocked independently.
  bytes.set([255,216,255,192,0,11,8,height>>8,height&255,width>>8,width&255,1,1,17,0])
  return new File([bytes],'camera.jpg',{type:'image/jpeg'})
}

it('compresses a large camera JPEG to a smaller square payload and releases its bitmap',async()=>{
  const original=cameraFile()
  const close=vi.fn()
  const bitmap= {width:1024,height:768,close}
  const decode=vi.fn(async()=>bitmap)
  vi.stubGlobal('createImageBitmap',decode)
  const drawImage=vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage} as unknown as ReturnType<HTMLCanvasElement["getContext"]>)
  const smaller=new Blob(['smaller'])
  // Canvas output is an actual JPEG-typed Blob; server still validates it.
  const jpeg=new Blob([smaller],{type:'image/jpeg'})
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(callback=>callback(jpeg))
  expect(await prepareProfilePhoto(original)).toBe(jpeg)
  expect(drawImage).toHaveBeenCalledWith(bitmap,128,0,768,768,0,0,512,512)
  expect(close).toHaveBeenCalledOnce()
})

it('preserves other formats and oversized or unrecognized JPEGs for server validation',async()=>{
  const decode=vi.fn()
  vi.stubGlobal('createImageBitmap',decode)
  for(const file of [cameraFile(10000,10000),new File([new Uint8Array(256*1024)],'camera.jpg',{type:'image/jpeg'}),new File([new Uint8Array(256*1024)],'photo.webp',{type:'image/webp'})]){
    expect(await prepareProfilePhoto(file)).toBe(file)
  }
  expect(decode).not.toHaveBeenCalled()
})
