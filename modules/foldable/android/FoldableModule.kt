package io.github.hyodotdev.crosstive.foldable

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** The Kotlin implementation of the Foldable module: Jetpack's WindowManager and the hinge's sensor. */
class FoldableModule : FoldableSpec {
    override suspend fun state(): FoldState? = FoldStates.all().first()

    // The first one is how it is now, and no change.
    override fun changed(): Flow<FoldChange> = FoldStates.all().drop(1).map(::FoldChange)
}
