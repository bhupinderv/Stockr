// Builds elements. Text always goes in as text, never as HTML, so API data cannot inject markup.
const SVG = 'http://www.w3.org/2000/svg';

const present = (children) => children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);

function build(element, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'value') element.value = value;
    else if (key === 'checked') element.checked = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...present(children));
  return element;
}

export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const s = (tag, props, ...children) => build(document.createElementNS(SVG, tag), props, children);

// Replaces everything inside an element, skipping empty parts.
export const fill = (element, ...children) => element.replaceChildren(...present(children));
