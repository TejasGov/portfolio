import { Component, Suspense, lazy, useEffect } from 'react'
import { ScrollTrigger, startScroll } from './lib/scroll'
import Book from './Book'
import Landing from './landing/Landing'
import Prologue from './chapters/Prologue'
import ChapterOne from './chapters/ChapterOne'
import ChapterTwo from './chapters/ChapterTwo'
import ChapterThree from './chapters/ChapterThree'
import ChapterFour from './chapters/ChapterFour'
import ChapterFive from './chapters/ChapterFive'
import Epilogue from './chapters/Epilogue'
import PageTurn from './scroll/PageTurn'
import Takeover from './stage/Takeover'

const Stage = lazy(() => import('./stage/Stage'))

/** If the 3D stage fails (driver, chunk load), the book still reads: render nothing in its place. */
class StageBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

const hasWebGL = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
})()

if (!hasWebGL) document.documentElement.dataset.nogl = ''
else {
  // Start the mesh and just one panorama before React and the Three.js chunk.
  // The plain title never needs either download. Match the loaders' CORS mode.
  const sky = matchMedia('(max-width: 760px)').matches ? 'sky-phone' : 'sky'
  for (const href of ['/landing/stage.glb', `/landing/${sky}.webp`]) {
    const link = document.createElement('link')
    Object.assign(link, { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href })
    document.head.append(link)
  }
}

export default function App() {
  useEffect(() => {
    const stop = startScroll()
    // Fonts and images change heights after first paint; re-measure every trigger once they land.
    document.fonts?.ready.then(() => ScrollTrigger.refresh())
    addEventListener('load', () => ScrollTrigger.refresh(), { once: true })
    return stop
  }, [])

  return (
    <>
      {hasWebGL && (
        <StageBoundary>
          <Suspense fallback={null}>
            <Stage />
          </Suspense>
        </StageBoundary>
      )}
      <Takeover />
      <PageTurn />
      <Book />
      <main className="relative z-10">
        <Landing />
        <Prologue />
        <ChapterOne />
        <ChapterTwo />
        <ChapterThree />
        <ChapterFour />
        <ChapterFive />
        <Epilogue />
      </main>
      <div className="grain" aria-hidden="true" />
    </>
  )
}
