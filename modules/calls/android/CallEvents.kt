package io.github.hyodotdev.crosstive.calls

import io.github.hyodotdev.crosstive.Broadcast

/** What the app hears. They wait: the app may start for a call, before JavaScript listens. */
internal object CallEvents {
    val answered = Broadcast<CallId>(waits = true)
    val ended = Broadcast<CallId>(waits = true)
    val muteChanged = Broadcast<MuteChange>(waits = true)
    val holdChanged = Broadcast<HoldChange>(waits = true)
    val audioChanged = Broadcast<AudioChange>(waits = true)
}
