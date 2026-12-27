;; Regenerate counter.wasm from this directory:
;;   bunx --package wabt wat2wasm counter.wat -o counter.wasm
(module
  (import "host" "record" (func $record (param i32)))
  (global $count (mut i32) (i32.const 0))
  (func (export "increment") (result i32)
    (global.set $count (i32.add (global.get $count) (i32.const 1)))
    (call $record (global.get $count))
    (global.get $count))
  (func (export "read") (result i32) (global.get $count))
  (func (export "reset") (global.set $count (i32.const 0)))
  (func (export "trap") unreachable))
