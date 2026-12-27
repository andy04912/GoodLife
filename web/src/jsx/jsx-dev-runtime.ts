import * as react from 'react/jsx-dev-runtime';
import type { ElementType, Key } from 'react';
import { paint } from './paint.ts';

export type { JSX } from 'react';
export const Fragment = react.Fragment;
type Props = { children?: unknown };
type Dev = (type: ElementType, props: unknown, key: Key | undefined, many: boolean, source: unknown, self: unknown) => unknown;
export const jsxDEV: Dev = (type, props, key, many, source, self) => { const p = props as Props, x = paint(type, p); return (react as unknown as { jsxDEV: Dev }).jsxDEV(type, x ? { ...p, ...x } : p, key, many, source, self); };
