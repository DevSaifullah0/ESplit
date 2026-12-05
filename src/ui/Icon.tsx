// One authored icon family: 24-unit grid, 2px round strokes.
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

export type IconName =
  | 'plus' | 'chevron' | 'users' | 'list' | 'person' | 'offline' | 'alert'
  | 'check' | 'share' | 'close' | 'retry' | 'settings' | 'swap' | 'trash' | 'edit' | 'link'
  | 'home' | 'chart' | 'search' | 'sun' | 'moon' | 'device' | 'arrowUp' | 'arrowDown' | 'clock' | 'logout'
  | 'wallet' | 'calendar' | 'cloud' | 'eye' | 'eyeOff' | 'mail' | 'lock' | 'back' | 'camera' | 'bell'
  | 'food' | 'cart' | 'car' | 'plane' | 'bolt' | 'bag' | 'ticket' | 'heart' | 'gift' | 'tag' | 'receipt' | 'message' | 'globe';

const paths: Record<IconName, React.ReactNode> = {
  home: <Path d="M3.5 10.5L12 3.5l8.5 7M5.5 9v11h13V9M10 20v-6h4v6" />,
  chart: <Path d="M4 20h16M7 16.5V11M12 16.5V6.5M17 16.5v-3.5" />,
  search: (
    <>
      <Circle cx={11} cy={11} r={6.5} />
      <Path d="M16 16l4.5 4.5" />
    </>
  ),
  sun: (
    <>
      <Circle cx={12} cy={12} r={4} />
      <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <Path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z" />,
  device: <Path d="M7.5 2.5h9a1.5 1.5 0 011.5 1.5v16a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 016 20V4a1.5 1.5 0 011.5-1.5zM11 18.5h2" />,
  arrowUp: <Path d="M7 17L17 7M9 7h8v8" />,
  arrowDown: <Path d="M17 7L7 17M15 17H7V9" />,
  clock: (
    <>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M12 7.5V12l3 2" />
    </>
  ),
  logout: <Path d="M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h10" />,
  wallet: <Path d="M4 7.5h14.5a1.5 1.5 0 011.5 1.5v9.5a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 18.5v-13A1.5 1.5 0 015.5 4H16v3.5M16 13.5h.01" />,
  bell: <Path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15l1.5-2zM10 20.5a2 2 0 004 0" />,
  calendar: <Path d="M5 5.5h14a1 1 0 011 1V19a1 1 0 01-1 1H5a1 1 0 01-1-1V6.5a1 1 0 011-1zM4 10h16M8.5 3.5v4M15.5 3.5v4" />,
  cloud: <Path d="M7 18.5a4.5 4.5 0 01-.6-9A6 6 0 0118 10.5a4 4 0 01-1 8H7z" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  eye: (
    <>
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <Circle cx={12} cy={12} r={3} />
    </>
  ),
  eyeOff: <Path d="M3 3l18 18M10.6 6a9.7 9.7 0 011.4-.1c6 0 9.5 6.1 9.5 6.1a16 16 0 01-2.4 3.1M6.6 6.7C4 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 004.6-1.2M9.9 9.9a3 3 0 004.2 4.2" />,
  chevron: <Path d="M9 5l7 7-7 7" />,
  back: <Path d="M15 5l-7 7 7 7" />,
  mail: <Path d="M4.5 5.5h15a1 1 0 011 1v11a1 1 0 01-1 1h-15a1 1 0 01-1-1v-11a1 1 0 011-1zM4 7l8 6 8-6" />,
  lock: <Path d="M6.5 10.5h11a1 1 0 011 1V19a1 1 0 01-1 1h-11a1 1 0 01-1-1v-7.5a1 1 0 011-1zM8.5 10.5V8a3.5 3.5 0 017 0v2.5M12 14.5v2" />,
  users: (
    <>
      <Circle cx={9} cy={8} r={3.5} />
      <Path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
      <Path d="M15.5 4.8a3.5 3.5 0 010 6.4M18 14.8c1.8.8 3 2.6 3.5 5.2" />
    </>
  ),
  list: <Path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  person: (
    <>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21c1-4.2 4.1-6.5 8-6.5s7 2.3 8 6.5" />
    </>
  ),
  offline: <Path d="M3 3l18 18M8.5 8.6A6 6 0 006 19h11M18.6 17.6A4.5 4.5 0 0017 9.1a6 6 0 00-6.9-4" />,
  alert: <Path d="M12 3.5l9.5 17h-19L12 3.5zM12 10v4.5M12 17.6v.01" />,
  check: <Path d="M4.5 12.5l5 5L19.5 7" />,
  share: <Path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 12v7.5h14V12" />,
  close: <Path d="M6 6l12 12M18 6L6 18" />,
  retry: <Path d="M20 11.5A8 8 0 105.6 17M20 4.5v7h-7" />,
  settings: (
    <>
      <Circle cx={12} cy={12} r={3} />
      <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
  swap: <Path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />,
  trash: <Path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6" />,
  camera: (
    <>
      <Path d="M3.5 8.5A1.5 1.5 0 015 7h2.5l1.5-2.5h6L16.5 7H19a1.5 1.5 0 011.5 1.5V18A1.5 1.5 0 0119 19.5H5A1.5 1.5 0 013.5 18V8.5z" />
      <Circle cx={12} cy={13} r={3.5} />
    </>
  ),
  edit: <Path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  link: <Path d="M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1 1M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1-1" />,
  food: <Path d="M7 3.5V10a2 2 0 002 2v8.5M5 3.5v5M9 3.5v5M17 20.5V3.5c-2 1.5-3 4-3 7.5h3" />,
  cart: (
    <>
      <Path d="M3 4.5h2.5l2 10.5h10l2-7.5H7" />
      <Circle cx={9} cy={19} r={1.25} />
      <Circle cx={16.5} cy={19} r={1.25} />
    </>
  ),
  car: (
    <>
      <Path d="M4 16.5v-4l2-5h12l2 5v4M4 12.5h16M4 16.5h16" />
      <Circle cx={7.5} cy={16.5} r={1.75} />
      <Circle cx={16.5} cy={16.5} r={1.75} />
    </>
  ),
  plane: <Path d="M21 3l-7.5 18-3-7.5L3 10.5 21 3zM10.5 13.5L21 3" />,
  bolt: <Path d="M13 2.5L5 13.5h6l-1 8 8-11h-6l1-8z" />,
  bag: <Path d="M5 8h14l-1 12.5H6L5 8zM9 8V6.5a3 3 0 016 0V8" />,
  ticket: <Path d="M3.5 7.5h17v3a1.5 1.5 0 000 3v3h-17v-3a1.5 1.5 0 000-3v-3zM14 7.5v9" />,
  heart: <Path d="M12 20s-7.5-4.5-7.5-10A4 4 0 0112 7.5 4 4 0 0119.5 10c0 5.5-7.5 10-7.5 10z" />,
  gift: <Path d="M4 9h16v3H4V9zM5.5 12v8.5h13V12M12 9v11.5M12 9c-1.5-3-5.5-3.5-5.5-1S12 9 12 9zm0 0c1.5-3 5.5-3.5 5.5-1S12 9 12 9z" />,
  tag: (
    <>
      <Path d="M3.5 12.5V4h8.5l8.5 8.5-8.5 8.5-8.5-8.5z" />
      <Circle cx={8} cy={8.5} r={1.25} />
    </>
  ),
  receipt: <Path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21V3zM9 8h6M9 12h6M9 16h3" />,
  message: <Path d="M4 5.5h16v11H9l-5 4v-15zM8 10h8M8 13h5" />,
  globe: (
    <>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z" />
    </>
  ),
};

export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {paths[name]}
    </Svg>
  );
}
