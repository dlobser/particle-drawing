/**
 * When effects are on (core/effects/activity.ts): active range and fades for forces, fluids and feedback
 * trails (their own `enabled` stays where it is registered). Group "Active".
 */
import { activityProps } from '../effects/activity';
import { registerProperties } from './registry';

registerProperties([...activityProps('node:force'), ...activityProps('node:fluid'), ...activityProps('layer', 'feedback.')]);
