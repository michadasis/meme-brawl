const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

// what goes inside each icon's <svg>, <Icon> wraps it. All drawn on a 24x24 grid
export const ICON = {
  like: `<path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3zm0 0 4-7a2.2 2.2 0 0 1 3 2.3L13.3 9H19a2 2 0 0 1 2 2.3l-1.3 7A2 2 0 0 1 17.7 20H7" ${line}/>`,
  dislike: `<path d="M17 14V4h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3zm0 0-4 7a2.2 2.2 0 0 1-3-2.3l.7-3.7H5a2 2 0 0 1-2-2.3l1.3-7A2 2 0 0 1 6.3 4H17" ${line}/>`,
  mid: `<circle cx="12" cy="12" r="9" ${line}/><path d="M8.5 15h7M9 9.5v.5M15 9.5v.5" ${line}/>`,
  buddy: `<path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" ${line}/><path d="M9 12.2l2 1.8 4-4" ${line}/>`,
  soundOn: `<path d="M4 9h3.5L12 5v14l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" ${line}/>`,
  soundOff: `<path d="M4 9h3.5L12 5v14l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" ${line}/>`,
  copy: `<rect x="8" y="8" width="12" height="12" rx="2.5" ${line}/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" ${line}/>`,
  chevL: `<path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  chevR: `<path d="M9.5 5.5 16 12l-6.5 6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  dice: `<rect x="3.5" y="3.5" width="17" height="17" rx="4" ${line}/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>`,
  reroll: `<path d="M20 11a8 8 0 0 0-14.8-3.5M4 13a8 8 0 0 0 14.8 3.5" ${line}/><path d="M4 4v4h4M20 20v-4h-4" ${line}/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5" ${line}/>`,
  crown: `<path d="M4 8l4 4 4-7 4 7 4-4-2 11H6z" fill="currentColor"/>`,
  download: `<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" ${line}/>`,
  close: `<path d="M6 6l12 12M18 6 6 18" ${line}/>`,
  plus: `<path d="M12 5v14M5 12h14" ${line}/>`,
  pen: `<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" ${line}/>`,
  music: `<path d="M9 18V6l11-2v12" ${line}/><circle cx="6.5" cy="18" r="2.5" ${line}/><circle cx="17.5" cy="16" r="2.5" ${line}/>`,
  musicOff: `<path d="M9 18V6l11-2v12" ${line} opacity=".4"/><circle cx="6.5" cy="18" r="2.5" ${line} opacity=".4"/><path d="M4 4l16 16" ${line}/>`,
  chat: `<path d="M5 18.5V6.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H9.5z" ${line}/><path d="M9 9.5h6M9 12.5h3.5" ${line}/>`,
  send: `<path d="M4.5 12 19.5 5l-4 14-3.5-5.5z" ${line}/><path d="m12 13.5 7.5-8.5" ${line}/>`,
  link: `<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" ${line}/>`,
};
