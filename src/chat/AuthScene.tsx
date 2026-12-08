import { useRef } from 'react'
import type { PointerEvent } from 'react'

/** A small isometric map of a thought becoming a connected workspace. */
export default function AuthScene() {
  const scene = useRef<HTMLDivElement>(null)
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2
    const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2
    scene.current?.style.setProperty('--scene-x', `${x * 12}px`)
    scene.current?.style.setProperty('--scene-y', `${y * 10}px`)
  }
  const reset = () => {
    scene.current?.style.setProperty('--scene-x', '0px')
    scene.current?.style.setProperty('--scene-y', '0px')
  }

  return <div className="fc-auth-scene" ref={scene} onPointerMove={move} onPointerLeave={reset} aria-hidden="true">
    <svg viewBox="0 0 640 540" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
      <defs>
        <linearGradient id="auth-floor" x1="120" y1="95" x2="550" y2="440" gradientUnits="userSpaceOnUse"><stop stopColor="#342243"/><stop offset=".54" stopColor="#21192D"/><stop offset="1" stopColor="#100E18"/></linearGradient>
        <linearGradient id="auth-card" x1="236" y1="125" x2="445" y2="341" gradientUnits="userSpaceOnUse"><stop stopColor="#402B55"/><stop offset="1" stopColor="#1A1524"/></linearGradient>
        <linearGradient id="auth-core" x1="275" y1="128" x2="380" y2="250" gradientUnits="userSpaceOnUse"><stop stopColor="#F3DEFF"/><stop offset=".52" stopColor="#C79DF5"/><stop offset="1" stopColor="#75509C"/></linearGradient>
        <radialGradient id="auth-aura"><stop stopColor="#B989EF" stopOpacity=".3"/><stop offset="1" stopColor="#B989EF" stopOpacity="0"/></radialGradient>
        <filter id="auth-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="11"/></filter>
      </defs>

      <circle cx="322" cy="280" r="232" fill="url(#auth-aura)"/>
      <g className="fc-scene-grid" stroke="#A884C4" strokeOpacity=".12" strokeWidth="1">
        <path d="M65 268 315 125l264 150M44 301l271-155 283 162M43 337l272-156 283 163M48 375l267-156 279 161M85 403l230-132 237 136M129 428l186-107 192 110"/>
        <path d="M103 228 513 463M147 202l409 235M191 176l410 235M235 151l366 210M279 126l322 185M59 324l321 184M58 275l377 218M85 236l408 234"/>
      </g>

      <g className="fc-scene-platform">
        <path d="M111 305 320 186l214 123-214 122-209-120Z" fill="#0B0A10" stroke="#8766A8" strokeOpacity=".55"/>
        <path d="m111 305 209 120 214-116v22L320 454 111 329v-24Z" fill="#17111F" stroke="#76578E" strokeOpacity=".55"/>
        <path d="M111 306 320 184l214 124-214 120-209-122Z" fill="url(#auth-floor)" stroke="#AB82D1" strokeOpacity=".7"/>
        <path d="m148 307 172-99 176 101-176 99-172-101Z" stroke="#A882C9" strokeOpacity=".32"/>
        <path d="m186 307 134-77 139 79-139 78-134-80Z" stroke="#A882C9" strokeOpacity=".28"/>
        <path d="m227 307 93-54 97 56-97 55-93-57Z" stroke="#A882C9" strokeOpacity=".22"/>
      </g>

      <g className="fc-scene-trails" stroke="#D5AEFF" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="4 8">
        <path d="M146 264c57-35 97-24 150 13"/><path d="M390 278c44-31 82-31 133-63"/><path d="M326 341c8 41-19 69-65 94"/>
      </g>

      <g className="fc-scene-card fc-scene-card-a">
        <path d="m117 197 78-45 82 47-78 46-82-48Z" fill="#3D2B50" stroke="#BE96E3"/>
        <path d="m117 197 82 48v69l-82-48v-69Z" fill="#23192E" stroke="#9B77BD"/>
        <path d="m199 245 78-46v68l-78 47v-69Z" fill="#16121F" stroke="#8D6BAD"/>
        <path d="m140 218 37 21m-37-7 52 30m-52-16 42 24" stroke="#D8B8F7" strokeOpacity=".8" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="246" cy="230" r="6" fill="#C89AEA"/>
      </g>

      <g className="fc-scene-card fc-scene-card-b">
        <path d="m394 178 82-47 82 47-82 48-82-48Z" fill="#3A2A4C" stroke="#C7A2E8"/>
        <path d="m394 178 82 48v78l-82-48v-78Z" fill="#251B31" stroke="#9F7BBF"/>
        <path d="m476 226 82-48v78l-82 48v-78Z" fill="#17121F" stroke="#8664A4"/>
        <circle cx="428" cy="219" r="8" fill="#CAA2EF"/><path d="m447 230 17 10m-17 6 17 10m-44-13 18 10" stroke="#DCC2F5" strokeWidth="3" strokeLinecap="round"/>
      </g>

      <g className="fc-scene-card fc-scene-card-c">
        <path d="m216 357 77-44 76 44-76 44-77-44Z" fill="#49315D" stroke="#CC9DF4"/>
        <path d="m216 357 77 44v68l-77-45v-67Z" fill="#291D34" stroke="#A57AC6"/>
        <path d="m293 401 76-44v67l-76 45v-68Z" fill="#17121F" stroke="#9774B4"/>
        <path d="m239 375 25 14v34m0-34 27-16m-27 50 27-16" stroke="#E1C4FF" strokeWidth="3" strokeLinecap="round"/>
      </g>

      <g className="fc-scene-center">
        <ellipse cx="323" cy="318" rx="87" ry="37" fill="#DAB6FF" opacity=".28" filter="url(#auth-glow)"/>
        <path d="m253 240 70-40 74 41-74 44-70-45Z" fill="#3E2A51" stroke="#C9A2EA"/>
        <path d="m253 240 70 45v57l-70-42v-60Z" fill="#291C37" stroke="#B18CD1"/>
        <path d="m323 285 74-44v60l-74 41v-57Z" fill="#1C1526" stroke="#9872BC"/>
        <path d="m279 221 44-25 46 26-46 28-44-29Z" fill="url(#auth-core)" stroke="#F5E4FF" strokeOpacity=".82"/>
        <path d="m279 221 44 29v54l-44-27v-56Z" fill="#A979DB" stroke="#E6C9FA"/>
        <path d="m323 250 46-28v55l-46 27v-54Z" fill="#7F58AD" stroke="#D0A7F3"/>
        <path d="m302 216 21-12 22 13-22 14-21-15Z" fill="#FFF5FF" opacity=".82"/>
      </g>

      <g className="fc-scene-sparks" fill="#E3C5FF">
        <circle cx="97" cy="218" r="3"/><circle cx="539" cy="118" r="3"/><circle cx="520" cy="355" r="2.5"/><circle cx="165" cy="407" r="2"/>
        <path d="m350 123 2 9 9 2-9 2-2 9-2-9-9-2 9-2 2-9ZM443 100l1.5 7 7 1.5-7 1.5-1.5 7-1.5-7-7-1.5 7-1.5 1.5-7Z"/>
      </g>
    </svg>
    <span className="fc-scene-caption fc-scene-caption-a">01 / A QUESTION</span>
    <span className="fc-scene-caption fc-scene-caption-b">02 / A CONNECTION</span>
    <span className="fc-scene-caption fc-scene-caption-c">03 / A NEW DIRECTION</span>
  </div>
}
