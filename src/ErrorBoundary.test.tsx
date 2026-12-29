// @vitest-environment jsdom
import {render, screen, cleanup} from '@testing-library/react'
import {afterEach,describe,expect,it,vi} from 'vitest'
import ErrorBoundary,{ErrorPage} from './ErrorBoundary'
afterEach(()=>cleanup())
describe('Error screens',()=>{
  it('offers navigation out of a missing page',()=>{
    render(<ErrorPage missing/>)
    expect(screen.getByRole('heading',{name:/out of range/i})).toBeTruthy()
    expect(screen.getByRole('link',{name:/open fathom/i}).getAttribute('href')).toBe('/app')
  })
  it('recovers a render failure without exposing the error',()=>{
    const error=vi.spyOn(console,'error').mockImplementation(()=>{})
    function Broken():never {throw new Error('private details')}
    try{
      render(<ErrorBoundary><Broken/></ErrorBoundary>)
      expect(screen.getByRole('heading',{name:/signal lost/i})).toBeTruthy()
      expect(screen.getByRole('button',{name:/try again/i})).toBeTruthy()
      expect(screen.queryByText('private details')).toBeNull()
    }finally{error.mockRestore()}
  })
})
