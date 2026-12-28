import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant, type QuickJSContext } from 'quickjs-emscripten-core'

// No browser objects, host callbacks, module loader, filesystem or network
// are exposed to the VM. Only strings cross the interpreter boundary.
const setup = `
const elements=new Map(), changes=[]
function mount(rows){
  for(const [id,textContent,value,checked,className] of rows){
    const events=new Map()
    const el={id,textContent,value,checked,className,
      addEventListener(type,fn){events.set(type,fn)},
      dispatch(type){const fn=this['on'+type]||events.get(type);if(fn)fn.call(this,{type,target:this,currentTarget:this})}}
    elements.set(id,new Proxy(el,{set(obj,key,val){
      if(['textContent','value','checked','className'].includes(key))changes.push([id,key,val])
      obj[key]=val;return true
    }}))
  }
}
const document={getElementById:id=>elements.get(id)||null,querySelector:s=>s.startsWith('#')?elements.get(s.slice(1))||null:null}
function dispatch(e){
  const el=elements.get(e.id)
  if(!el)return
  if(e.value!=null)el.value=e.value
  if(e.checked!=null)el.checked=e.checked
  el.dispatch(e.type)
}
`
let vm: QuickJSContext
let deadline = 0
function run(code: string, output = false) {
  deadline = Date.now() + 150
  const result = vm.evalCode(code)
  if (result.error) {
    result.error.dispose()
    throw Error()
  }
  try {
    if (output) {
      if (vm.typeof(result.value) !== 'string') throw Error()
      const data = vm.getString(result.value)
      if (data.length > 65536) throw Error()
      const changes = JSON.parse(data)
      if (
        !Array.isArray(changes) ||
        changes.length > 500 ||
        changes.some((c) => !Array.isArray(c) || c.length !== 3)
      )
        throw Error()
      self.postMessage(changes)
    }
  } finally {
    result.value.dispose()
  }
}
self.onmessage = async ({ data }) => {
  try {
    if (data.nodes) {
      const module = await newQuickJSWASMModuleFromVariant(variant)
      vm = module.newContext()
      vm.runtime.setMemoryLimit(12 * 1024 * 1024)
      vm.runtime.setMaxStackSize(256 * 1024)
      vm.runtime.setInterruptHandler(() => Date.now() > deadline)
      run(setup + '\nmount(' + JSON.stringify(data.nodes) + ')')
      run(data.js)
    } else run('dispatch(' + JSON.stringify(data) + ')')
    run('JSON.stringify(changes.splice(0))', true)
  } catch {
    self.postMessage(null)
  }
}
