declare module 'bwip-js' {
  interface BwipOptions {
    bcid: string;
    text: string;
    scale?: number;
    includetext?: boolean;
    backgroundcolor?: string;
    [key: string]: unknown;
  }

  interface BwipModule {
    toCanvas(canvas: HTMLCanvasElement, options: BwipOptions): HTMLCanvasElement;
  }

  const bwipjs: BwipModule;
  export function toCanvas(canvas: HTMLCanvasElement, options: BwipOptions): HTMLCanvasElement;
  export default bwipjs;
}
