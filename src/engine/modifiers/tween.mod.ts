/**
 * Tweens and morph targets (core/tween): registers the scene expander (engine/tween/expand.ts) that puts
 * computed in-betweens and morphed shapes into the evaluated scene. Nothing to do in the bake stage:
 * in-betweens bake like any stroke (their `__bakeKey` makes the bake cache re-bake when the pose changes).
 */
import '../tween/expand';
