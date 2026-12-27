import * as react from 'react/jsx-runtime';
import type { ElementType, Key } from 'react';
import { paint } from './paint.ts';

export type { JSX } from 'react';
export const Fragment = react.Fragment;
type Props = { children?: unknown };
export const jsx = (type: ElementType, props: Props, key?: Key) => { const x = paint(type, props); return react.jsx(type, x ? { ...props, ...x } : props, key); };
export const jsxs = (type: ElementType, props: Props, key?: Key) => { const x = paint(type, props); return react.jsxs(type, x ? { ...props, ...x } : props, key); };
