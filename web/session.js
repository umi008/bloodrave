// Which program the engine has, and with which mutes. The engine answers in
// order, so the last accepted answer is always the program it holds.
import { loopNames, muteMask } from './loops.js'

/** send(source, mask) resolves to {ok, line, column, message}. */
export function createSession(send) {
  let request = 0       // newest submit wins
  let sent = null       // last source the engine accepted
  let sentMask = 0      // and the mute mask that went with it

  return {
    get sent() { return sent },
    get mask() { return sentMask },
    /**
     * Offer a program. If it is rejected while playing(), the mutes still reach the last
     * good one. Resolves with the engine's answer plus changed, or null if a newer submit took over.
     */
    async submit(source, muted, playing = () => true) {
      const mine = ++request
      const mask = muteMask(loopNames(source), muted)
      const result = await send(source, mask)
      let changed = false
      if (result.ok) {
        changed = source !== sent || mask !== sentMask
        sent = source
        sentMask = mask
      } else if (mine === request && sent !== null && playing()) {
        const still = muteMask(loopNames(sent), muted)
        if (still !== sentMask && (await send(sent, still)).ok) {
          sentMask = still
          changed = true
        }
      }
      return mine === request ? { ...result, changed } : null
    },
  }
}
