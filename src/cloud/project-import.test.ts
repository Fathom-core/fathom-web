// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { importProject, sourcesFromDrop, sourcesFromFiles } from './project-import'

function file(path:string, content:string|Uint8Array) {
  const blob = new File([typeof content==='string'?content:content as BlobPart],path.split('/').at(-1)!)
  Object.defineProperty(blob,'webkitRelativePath',{value:path})
  return blob
}
describe('local project importer',()=>{
  it('preserves directory structure and removes the common folder root',async()=>{
    const result=await importProject(await sourcesFromFiles([file('website/index.html','<h1>Hello</h1>'),file('website/src/main.ts','const x=1')]))
    expect(result.name).toBe('website')
    expect(result.files).toEqual({'index.html':'<h1>Hello</h1>','src/main.ts':'const x=1'})
    expect(result.importedCount).toBe(2)
  })
  it('skips credentials, binary and traversal paths explicitly',async()=>{
    const result=await importProject(await sourcesFromFiles([
      file('example/index.html','hello'),file('example/.env','password'),file('example/node_modules/bad.js','never read'),
      file('example/__proto__/x','bad'),file('example/../bad','bad'),file('/absolute','bad'),file('example/image.png',new Uint8Array([0,255]))]))
    expect(result.files).toEqual({'index.html':'hello'})
    expect(result.ignoredCount).toBe(6)
    expect(result.warnings).toHaveLength(6)
    expect(result.warnings.join(' ')).toContain('potential credentials')
    expect(result.warnings.join(' ')).toContain('unsafe path')
  })
  it('limits files and total bytes, and prevents duplicate path collisions',async()=>{
    const text='x'.repeat(600000)
    const result=await importProject(await sourcesFromFiles([file('index.html',text),file('index.html','another'),file('other.html',text)]))
    expect(result.importedCount).toBe(1)
    expect(result.ignoredCount).toBe(2)
    expect(result.bytes).toBe(600000)
    const many=await importProject(await sourcesFromFiles(Array.from({length:125},(_,i)=>file(`src/${i}.txt`,'x'))))
    expect(many.importedCount).toBe(120)
    expect(many.ignoredCount).toBe(5)
  })
  it('reads directories in batches without reading excluded directories',async()=>{
    const makeFile=(name:string)=>({name,isFile:true,isDirectory:false,file:(resolve:(f:File)=>void)=>resolve(new File([name],name))})
    let excludedVisited=false
    const bad={name:'.git',isFile:false,isDirectory:true,createReader:()=>{excludedVisited=true;throw Error('must not read')}}
    const batches=[[makeFile('index.html'),bad],[makeFile('style.css')],[]]
    const directory={name:'project',isFile:false,isDirectory:true,createReader:()=>({readEntries:(resolve:(items:unknown[])=>void)=>resolve(batches.shift()||[])})}
    const data={items:[{kind:'file',webkitGetAsEntry:()=>directory}],files:[]} as unknown as DataTransfer
    const result=await importProject(await sourcesFromDrop(data))
    expect(result.files).toEqual({'index.html':'index.html','style.css':'style.css'})
    expect(result.ignoredCount).toBe(1)
    expect(excludedVisited).toBe(false)
  })
  it('supports cancelling an import',async()=>{
    const controller=new AbortController()
    controller.abort()
    await expect(importProject(await sourcesFromFiles([file('index.html','hello')]),controller.signal)).rejects.toThrow('Import cancelled')
  })
})
