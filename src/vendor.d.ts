export {};

declare global {
  interface Window {
    WebGLStrokePromptBar?: new (el: HTMLElement, options?: Record<string, unknown>) => any;
    WebGLAsciiOrbLoader?: new (options?: Record<string, unknown>) => any;
    WebGLAsciiTransition?: new (options?: Record<string, unknown>) => any;
    WebGLMorphAsciiLoader?: new (el: HTMLElement | string, options?: Record<string, unknown>) => any;
    WebGLSculptedNotification?: new (el: HTMLElement | string, options?: Record<string, unknown>) => any;
    WebGLSculptedAvatar?: new (el: HTMLElement | string, options?: Record<string, unknown>) => any;
    WebGLAmbientTotem?: new (el: HTMLElement | string | Record<string, unknown>, options?: Record<string, unknown>) => any;
    WebGLSculptedSwitch?: new (el: HTMLElement | string, options?: Record<string, unknown>) => any;
  }
}
