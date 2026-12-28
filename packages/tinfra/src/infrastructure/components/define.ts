import type { Component } from './model';

/** Describes a component. Pure: nothing is read, fetched or validated until an operation runs. */
export function defineComponent(component: Component): Component {
  return Object.freeze({ ...component });
}
