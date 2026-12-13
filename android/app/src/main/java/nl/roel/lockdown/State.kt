package nl.roel.lockdown

import org.json.JSONObject
import java.time.Instant

data class Pomodoro(val workMinutes: Int, val breakMinutes: Int, val rounds: Int)

data class Session(
    val id: String,
    val mode: String,
    val task: String,
    val startedAt: Long,
    val endsAt: Long,
    val pomodoro: Pomodoro?,
    /** Breaks bought with gems and past holds: start, length (ms), hold. */
    val pauses: List<Triple<Long, Long, Boolean>> = emptyList(),
    /** Paused: the timer stands still from here, the lock stays on. */
    val pausedAt: Long? = null,
)

data class Bedtime(
    val phase: String,
    val targetAt: Long?,
    val unlockAt: Long?,
    val status: String?,
    /** Start of the 15-minute sleep sequence. */
    val lockAt: Long? = null,
)

/** What the server sends on /api/stream (the parts the phone needs). */
data class LiveState(val session: Session?, val bedtime: Bedtime, val serverTime: Long)

data class Phase(val kind: String, val round: Int, val rounds: Int, val startsAt: Long, val endsAt: Long, val bought: Boolean = false) {
    val isBreak get() = kind == "break"
}

private fun time(value: Any?): Long? =
    (value as? String)?.takeIf { it.isNotBlank() && it != "null" }?.let { Instant.parse(it).toEpochMilli() }

fun parseState(json: String): LiveState {
    val o = JSONObject(json)
    val s = o.optJSONObject("session")
    val session = s?.let {
        val p = it.optJSONObject("pomodoro")
        Session(
            id = it.getString("id"),
            mode = it.getString("mode"),
            task = it.optString("task", ""),
            startedAt = time(it.getString("startedAt"))!!,
            endsAt = time(it.getString("endsAt"))!!,
            pomodoro = p?.let { pp -> Pomodoro(pp.getInt("workMinutes"), pp.getInt("breakMinutes"), pp.getInt("rounds")) },
            pauses = it.optJSONArray("pauses")?.let { arr ->
                (0 until arr.length()).map { i ->
                    val pause = arr.getJSONObject(i)
                    Triple(time(pause.getString("at"))!!, (pause.getDouble("minutes") * 60_000).toLong(), pause.optBoolean("hold", false))
                }
            } ?: emptyList(),
            pausedAt = time(it.opt("pausedAt")),
        )
    }
    val b = o.getJSONObject("bedtime")
    val bedtime = Bedtime(
        phase = b.optString("phase", "off"),
        targetAt = time(b.opt("targetAt")),
        unlockAt = time(b.opt("unlockAt")),
        status = if (b.isNull("status")) null else b.optString("status"),
        lockAt = time(b.opt("lockAt")),
    )
    return LiveState(session, bedtime, time(o.getString("serverTime"))!!)
}

/** Same rules as the server (src/lib/pomodoro.ts): no break after the last round. */
fun phaseAt(session: Session, realNow: Long): Phase {
    // Paused: time stands still (the lock stays on). A bought break is a pause after which the plan carries on.
    var now = session.pausedAt?.let { minOf(realNow, it) } ?: realNow
    var shift = 0L
    for ((start, length, hold) in session.pauses.sortedBy { it.first }) {
        if (now < start) break
        if (now < start + length) {
            if (hold) { now = start; break }
            return Phase("break", 1, session.pomodoro?.rounds ?: 1, start, start + length, bought = true)
        }
        shift += length
    }
    val p = planPhase(session.copy(endsAt = session.endsAt - shift), now - shift)
    return p.copy(startsAt = p.startsAt + shift, endsAt = p.endsAt + shift)
}

private fun planPhase(session: Session, now: Long): Phase {
    val plan = session.pomodoro
    if (plan == null || plan.rounds <= 1 || plan.breakMinutes <= 0) {
        return Phase("work", 1, 1, session.startedAt, session.endsAt)
    }
    val work = plan.workMinutes * 60_000L
    val cycle = work + plan.breakMinutes * 60_000L
    val index = minOf(plan.rounds - 1, (maxOf(0L, now - session.startedAt) / cycle).toInt())
    val cycleStart = session.startedAt + index * cycle
    val inBreak = index < plan.rounds - 1 && now >= cycleStart + work
    return if (inBreak) Phase("break", index + 1, plan.rounds, cycleStart + work, cycleStart + cycle)
    else Phase("work", index + 1, plan.rounds, cycleStart, minOf(session.endsAt, cycleStart + work))
}

/** Why the phone has to stay in Lockdown right now: "focus", "bedtime" or null. */
/**
 * The phone locks at the bedtime itself, not at the start of the sleep sequence (the PC does that 15 minutes before):
 * until the lights go out you can still use it.
 */
fun phoneBedtimeLocked(b: Bedtime, now: Long): Boolean =
    b.phase == "locked" && b.status == "scheduled" && (b.targetAt == null || now >= b.targetAt) && (b.unlockAt == null || now < b.unlockAt)

fun lockReason(state: LiveState, now: Long): String? {
    val b = state.bedtime
    if (phoneBedtimeLocked(b, now)) return "bedtime"
    val s = state.session ?: return null
    // Paused: the end moves on when it resumes, so the lock stays.
    if (s.pausedAt == null && now >= s.endsAt) return null
    return if (phaseAt(s, now).isBreak) null else "focus"
}

fun clock(ms: Long): String {
    val total = maxOf(0L, (ms + 999) / 1000)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
