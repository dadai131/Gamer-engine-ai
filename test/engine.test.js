import test from 'node:test';
import assert from 'node:assert/strict';
import {selectEngine} from '../src/engine.js';
test('default Sketchware',()=>assert.equal(selectEngine({kind:'app'}).mode,'sketchware'));
test('auto 2D',()=>assert.equal(selectEngine({kind:'2d',mode:'auto'}).engine,'canvas2d'));
test('auto 3D',()=>assert.equal(selectEngine({kind:'3d',mode:'auto'}).engine,'gles3d'));
test('unsupported engine fails',()=>assert.throws(()=>selectEngine({kind:'3d',preferred:'godot'})));
