import { useRef, useState, type SyntheticEvent } from 'react'

type FilmEvent = SyntheticEvent<HTMLVideoElement>

/** A decoder can fail after playback has started. Keep the last playable
 * position through one automatic format change and any explicit retries. */
export function useFilmRecovery() {
  const [failed, setFailed] = useState(false)
  const wanted = useRef(false)
  const recovered = useRef(false)
  const resume = useRef<number | null>(null)
  const checkpoint = useRef(0)

  function recover(video: HTMLVideoElement) {
    // A replacement may fail before its first frame, while currentTime is 0.
    if (video.currentTime > 0) checkpoint.current = video.currentTime
    const next = Array.from(video.querySelectorAll('source')).find(
      source => source.src !== video.currentSrc && video.canPlayType(source.type)
    )
    if (recovered.current || !next) {
      setFailed(true)
      return
    }
    recovered.current = true
    resume.current = checkpoint.current
    video.src = next.src
    video.load()
  }

  function loaded(video: HTMLVideoElement) {
    if (resume.current === null) return
    if (resume.current > 0) video.currentTime = resume.current
    resume.current = null
    const bounds = video.getBoundingClientRect()
    if (wanted.current && !document.hidden && bounds.bottom > 0 && bounds.top < innerHeight) {
      void video.play().catch(() => { wanted.current = false })
    }
  }

  function retry(video: HTMLVideoElement) {
    recovered.current = false
    wanted.current = true
    resume.current = checkpoint.current
    setFailed(false)
    video.removeAttribute('src')
    video.load()
    void video.play().catch(() => { wanted.current = false })
  }

  return { failed, retry, events: {
    onPlay: () => { wanted.current = true },
    onPause: ({ currentTarget: v }: FilmEvent) => {
      if (!v.error && resume.current === null) wanted.current = false
    },
    onTimeUpdate: ({ currentTarget: v }: FilmEvent) => {
      if (!v.error && !v.seeking && v.readyState >= 2 && resume.current === null) checkpoint.current = v.currentTime
    },
    onLoadedMetadata: ({ currentTarget: v }: FilmEvent) => loaded(v),
    onError: ({ target, currentTarget: v }: FilmEvent) => {
      if (target === v) recover(v)
      else if (target === v.lastElementChild) setFailed(true)
    },
  } }
}
