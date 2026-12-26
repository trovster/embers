export interface Card { heading: string; story: string; numbers?: [string, string][]; first: string; second?: string; /** Keeps out of the way of the view. */ aside?: boolean }
const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T
const set = (id: string, text: string) => { $(id).querySelector('strong')!.textContent = text }
export const metres = (m: number) => m < 1000 ? `${Math.floor(m)} m` : `${(Math.floor(m / 10) / 100).toFixed(2)} km`
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Everything drawn over the forest. */
export class UI {
  readonly root: HTMLElement
  private toastEnds = 0
  private heat = $<SVGSVGElement>('heat')
  private arc = this.heat.querySelector('circle')!
  constructor(root: HTMLElement) { this.root = root }

  state(name: 'title' | 'playing' | 'menu') { this.root.dataset.state = name; if (name !== 'menu') $('panel').hidden = true; if (name !== 'playing') { this.hint(''); $('toast').classList.remove('on') } }
  /** A name or a number that shows for a moment. */
  toast(big: string, small = '', seconds = 2.6) {
    const t = $('toast'); t.children[0]!.textContent = big; t.children[1]!.textContent = small; t.classList.add('on')
    clearTimeout(this.toastEnds); this.toastEnds = window.setTimeout(() => t.classList.remove('on'), seconds * 1000)
  }
  hint(text: string) { const h = $('hint'); if (text) h.textContent = text; h.classList.toggle('on', !!text) }
  /** The ring round the fire, at a spot on the screen. */
  ring(on: boolean, x = 0, y = 0, left = 0) {
    this.heat.classList.toggle('on', on)
    if (on) { this.heat.style.transform = `translate(${x}px, ${y}px)`; this.arc.style.strokeDasharray = `${left} 100` }
  }
  card({ heading, story, numbers = [], first, second, aside = false }: Card) {
    this.state('menu'); $('panel').classList.toggle('aside', aside)
    $('heading').textContent = heading; $('story').textContent = story
    $('numbers').replaceChildren(...numbers.map(([name, value]) => { const d = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = name; v.textContent = value; d.append(t, v); return d }))
    set('first', first); $('second').hidden = !second; if (second) set('second', second)
    $('panel').hidden = false; $('first').focus({ preventScroll: true })
  }
  /** Your best, under the names of the modes. */
  bests(night: number, endless: number) {
    $('night').querySelector('span')!.textContent = night ? `Best to dawn: ${clock(night)}` : 'Keep burning until dawn'
    $('endless').querySelector('span')!.textContent = endless ? `Best: ${metres(endless)}` : 'How far can you go?'
  }
  pressed(id: 'mute' | 'tilt', on: boolean) { $(id).setAttribute('aria-pressed', String(on)); if (id === 'tilt') this.root.classList.toggle('tilt', on) }
}
