// 测试专用：把 domain 层各模块汇成一个命名空间，方便 `import * as C`。src 里的代码不允许这样做（见 architecture.test.js）。
export * from '../../src/domain/time.js';
export * from '../../src/domain/dates.js';
export * from '../../src/domain/task.js';
export * from '../../src/domain/state.js';
