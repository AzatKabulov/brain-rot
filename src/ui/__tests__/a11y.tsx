/**
 * Accessibility audit helpers for rendered screens (used by the *.a11y.test.tsx files). Jest has no layout, so
 * "big enough" means the control, or something inside it, declares a height of at least 44 points; "named" means a
 * screen reader would have words to say (an explicit label, or visible text inside it).
 */
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MIN_TARGET } from '../theme';

const CONTROL_ROLES = ['button', 'switch', 'radio', 'checkbox', 'link', 'tab', 'adjustable'] as const;

type Node = { props?: Record<string, unknown>; children?: readonly unknown[] };

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

function descendants(node: Node): Node[] {
  const out: Node[] = [];
  const visit = (current: Node) => {
    for (const child of current.children ?? []) {
      if (isNode(child)) {
        out.push(child);
        visit(child);
      }
    }
  };
  visit(node);
  return out;
}

/** All the text written inside a node, in order. */
function textInside(node: Node): string {
  const parts: string[] = [];
  const visit = (current: Node) => {
    for (const child of current.children ?? []) {
      if (typeof child === 'string') parts.push(child);
      else if (isNode(child)) visit(child);
    }
  };
  visit(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** What a screen reader would say for this control, or '' if it would say nothing useful. */
export function spokenName(node: Node): string {
  const props = node.props ?? {};
  const label = props.accessibilityLabel ?? props['aria-label'];
  return (typeof label === 'string' && label.trim() ? label : textInside(node)).trim();
}

function heightOf(node: Node): number {
  const style = StyleSheet.flatten(node.props?.style as never) as { minHeight?: number; height?: number } | undefined;
  return Math.max(Number(style?.minHeight ?? 0), Number(style?.height ?? 0));
}

function declaredHeight(node: Node): number {
  return Math.max(heightOf(node), ...descendants(node).map(heightOf));
}

/** Everything wrong with the controls on screen right now. Empty means a screen reader user can use them. */
export function auditControls(): string[] {
  const issues: string[] = [];
  const seen = new Set<unknown>();
  for (const role of CONTROL_ROLES) {
    for (const control of screen.queryAllByRole(role)) {
      if (seen.has(control)) continue;
      seen.add(control);
      const name = spokenName(control);
      if (!name) issues.push(`a ${role} has no name a screen reader could say`);
      const state = (control.props.accessibilityState ?? {}) as { disabled?: boolean };
      if (!state.disabled && declaredHeight(control) < MIN_TARGET) {
        issues.push(`the ${role} "${name || '(unnamed)'}" does not declare a target of ${MIN_TARGET} points`);
      }
    }
  }
  return issues;
}

/** Headings on screen (a screen reader user jumps between them). React Native calls the role "header". */
export function headings(): string[] {
  return screen
    .queryAllByRole('header')
    .map(spokenName)
    .filter((name) => name.length > 0);
}
