import { useContext, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { EffectComposerContext } from '@react-three/postprocessing'
import { Quaternion, Vector3 } from 'three'

/** Keep the model sharp at rest. During camera travel, use a smaller drawing
 * buffer for both the scene and the effects. The CSS size and picking stay put. */
export function StudioResolution({ active, beforeCapture }: {
  active: boolean
  beforeCapture: React.MutableRefObject<(() => void) | null>
}) {
  const { composer } = useContext(EffectComposerContext)
  const { gl, size, invalidate, get } = useThree()
  const full = useThree(s => s.viewport.dpr)
  const moving = Math.min(full, Math.max(.75, Math.sqrt(1_200_000 / (size.width * size.height))))
  const position = useRef(new Vector3())
  const rotation = useRef(new Quaternion())
  const timer = useRef<number>()
  useLayoutEffect(() => {
    function restore() {
      if (timer.current === undefined) return
      window.clearTimeout(timer.current)
      timer.current = undefined
      const state = get()
      if (gl.getPixelRatio() === state.viewport.dpr) return
      gl.setPixelRatio(state.viewport.dpr)
      composer.setSize(state.size.width, state.size.height, false)
      invalidate()
    }
    beforeCapture.current = restore
    return () => {
      beforeCapture.current = null
      restore()
    }
  }, [active, beforeCapture, composer, get, gl, invalidate])
  useFrame(({ camera }) => {
    if (!active || moving >= full * .95) return
    // Orbit damping continues beyond a visible change. Ignore sub-pixel drift.
    const changed = position.current.distanceToSquared(camera.position) > 4e-6 ||
      Math.abs(rotation.current.dot(camera.quaternion)) < .99999998
    position.current.copy(camera.position)
    rotation.current.copy(camera.quaternion)
    if (!changed) return
    if (gl.getPixelRatio() !== moving) {
      gl.setPixelRatio(moving)
      composer.setSize(size.width, size.height, false)
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => beforeCapture.current?.(), 190)
  })
  return null
}
