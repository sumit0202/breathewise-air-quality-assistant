/**
 * A deliberately tiny DOM stand-in so rendering code can be tested with node:test and no
 * dependencies. It supports only what the views use: element creation, attributes, text, child
 * management, simple selectors and click listeners.
 */
export class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;

  appendChild<T extends FakeNode>(child: T): T {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  removeChild(child: FakeNode): void {
    this.childNodes = this.childNodes.filter((node) => node !== child);
    child.parentNode = null;
  }

  get textContent(): string {
    return this.childNodes.map((node) => node.textContent).join('');
  }
}

export class FakeText extends FakeNode {
  readonly data: string;
  constructor(data: string) {
    super();
    this.data = data;
  }
  override get textContent(): string {
    return this.data;
  }
}

const SELECTOR = /^([a-z0-9]+)?((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/;

export class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Array<() => void>>();

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toLowerCase();
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  get className(): string {
    return this.getAttribute('class') ?? '';
  }

  append(...nodes: Array<FakeNode | string>): void {
    for (const node of nodes)
      this.appendChild(typeof node === 'string' ? new FakeText(node) : node);
  }

  replaceChildren(...nodes: Array<FakeNode | string>): void {
    for (const child of [...this.childNodes]) this.removeChild(child);
    this.append(...nodes);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  hidden = false;
  checked = false;
  private valueOverride: string | null = null;

  /** Like a real form control, `value` reflects the attribute until it is assigned. */
  get value(): string {
    return this.valueOverride ?? this.getAttribute('value') ?? '';
  }

  set value(next: string) {
    this.valueOverride = next;
  }

  click(): void {
    this.dispatch('click');
  }

  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  matches(selector: string): boolean {
    const match = SELECTOR.exec(selector);
    if (!match) throw new Error(`Unsupported selector: ${selector}`);
    const [, tag, classes, attr, value] = match;
    if (tag && this.tagName !== tag) return false;
    const own = this.className.split(/\s+/);
    for (const name of (classes ?? '').split('.').filter(Boolean))
      if (!own.includes(name)) return false;
    if (attr && !this.attributes.has(attr)) return false;
    if (attr && value !== undefined && this.attributes.get(attr) !== value) return false;
    return true;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (node: FakeNode) => {
      for (const child of node.childNodes) {
        if (child instanceof FakeElement) {
          if (child.matches(selector)) found.push(child);
          visit(child);
        }
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

export function installFakeDocument(): void {
  const fakeDocument = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => new FakeText(text),
    createDocumentFragment: () => new FakeElement('#fragment'),
  };
  (globalThis as { document?: unknown }).document = fakeDocument;
}

/** Fake elements stand in for real ones at the view boundary. */
export const asElement = <T = HTMLElement>(element: FakeElement): T => element as unknown as T;
export const asFake = (element: unknown): FakeElement => element as FakeElement;
