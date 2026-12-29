// Which program the engine has, and with which mutes. The engine answers in
// order, so the last accepted answer is always the program it holds.
import { loopNames, muteMask } from './loops.js'

/** send(source, mask) resolves to {ok, line, column, message}. */
export function createSession(send) {
  let request = 0       // newest submit wins
  let sent = null       // last source the engine accepted
  let sentMask = 0      // and the mute mask that went with it
  let changed = false   // since the last answer that was not null

  return {
    get sent() { return sent },
    get mask() { return sentMask },
    /**
     * Offer a program. If it is rejected and remix() is true, the mutes still reach the last
     * good one. Resolves with the engine's answer plus changed, or null if a newer submit took over.
     */
    async submit(source, muted, remix = () => true) {
      const mine = ++request
      const mask = muteMask(loopNames(source), muted)
      const result = await send(source, mask)
      if (result.ok) {
        changed ||= source !== sent || mask !== sentMask
        sent = source
        sentMask = mask
      } else if (mine === request && sent !== null && remix()) {
        const still = muteMask(loopNames(sent), muted)
        if (still !== sentMask && (await send(sent, still)).ok) {
          sentMask = still
          changed = true
        }
      }
      if (mine !== request) return null
      const answer = { ...result, changed }
      changed = false
      return answer
    },
  }
}
