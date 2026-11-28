import { z } from 'zod';
import { androidString, javaString, xml } from './common.js';

export const projectId = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);
export const screenId = z.string().regex(/^[A-Z][a-zA-Z0-9]{0,62}Activity$/).max(70);
export const resourceId = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const text = z.string().max(4000).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF]*$/u);
const dimension = z.string().regex(/^(match_parent|wrap_content|[0-9]{1,4}dp)$/);
const color = z.string().regex(/^#[\da-fA-F]{6}(?:[\da-fA-F]{2})?$/);
const widgets = ['LinearLayout', 'TextView', 'EditText', 'Button', 'CheckBox', 'Switch',
  'RadioButton', 'ImageView', 'ProgressBar', 'SeekBar', 'Space'];
export const viewSchema = z.strictObject({
  id: resourceId, parent: resourceId.optional(), kind: z.enum(widgets),
  width: dimension.optional(), height: dimension.optional(),
  text: text.optional(), hint: text.optional(), checked: z.boolean().optional(),
  orientation: z.enum(['horizontal', 'vertical']).optional(),
  background: color.optional(),
  src: z.string().regex(/^@drawable\/[a-z][a-z0-9_]{0,62}$/).optional(),
});

export const styles = {
  LinearLayout: { orientation: 'orientation' },
  TextView: { text: 'text' },
  EditText: { text: 'text', hint: 'hint' },
  Button: { text: 'text' },
  CheckBox: { text: 'text', checked: 'checked' },
  Switch: { text: 'text', checked: 'checked' },
  RadioButton: { text: 'text', checked: 'checked' },
  ImageView: { src: 'src' },
  ProgressBar: {},
  SeekBar: {},
  Space: {},
};

export const actions = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('toast'), text }),
  z.strictObject({ op: z.literal('setText'), view: resourceId, text }),
  z.strictObject({ op: z.literal('copyText'), from: resourceId, to: resourceId }),
  z.strictObject({ op: z.literal('openScreen'), screen: screenId }),
  z.strictObject({ op: z.literal('finish') }),
  z.strictObject({ op: z.literal('setVisible'), view: resourceId, visible: z.boolean() }),
  z.strictObject({ op: z.literal('saveText'), view: resourceId, key: resourceId }),
  z.strictObject({ op: z.literal('loadText'), view: resourceId, key: resourceId, default: text.optional() }),
  z.strictObject({ op: z.literal('dialog'), title: text, message: text }),
]);
export const designSchema = z.strictObject({
  views: z.array(viewSchema).max(250),
  onCreate: z.array(actions).max(250).optional(),
  onClick: z.record(resourceId, z.array(actions).max(250)).optional(),
});

const textViews = new Set(['TextView', 'EditText', 'Button', 'CheckBox', 'Switch', 'RadioButton']);
const commonViewFields = new Set(['id', 'parent', 'kind', 'width', 'height', 'background']);

export function layoutName(screen) {
  return screen.slice(0, -8).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function renderActions(list, index, activity) {
  function requireView(id, needsText = false) {
    if (!index.has(id) || (needsText && !textViews.has(index.get(id).kind))) {
      throw new Error(`Widget ausente ou incompatível com o bloco: ${id}`);
    }
    return `findViewById(R.id.${id})`;
  }
  return list.map(block => {
    const value = javaString(block.text ?? '');
    const pref = 'getSharedPreferences("sketchware", MODE_PRIVATE)';
    const key = javaString(block.key ?? '');
    const textView = id => `((TextView) ${requireView(id, true)})`;
    switch (block.op) {
      case 'toast': return `Toast.makeText(${activity}, ${value}, Toast.LENGTH_SHORT).show();`;
      case 'setText': return `${textView(block.view)}.setText(${value});`;
      case 'copyText': return `${textView(block.to)}.setText(${textView(block.from)}.getText());`;
      case 'openScreen': return `startActivity(new Intent(${activity}, ${block.screen}.class));`;
      case 'finish': return 'finish();';
      case 'setVisible': return `${requireView(block.view)}.setVisibility(View.${block.visible ? 'VISIBLE' : 'GONE'});`;
      case 'saveText': return `${pref}.edit().putString(${key}, ${textView(block.view)}.getText().toString()).apply();`;
      case 'loadText': return `${textView(block.view)}.setText(${pref}.getString(${key}, ${javaString(block.default ?? '')}));`;
      case 'dialog': return `new AlertDialog.Builder(${activity}).setTitle(${javaString(block.title)}).setMessage(${javaString(block.message)}).setPositiveButton(android.R.string.ok, null).show();`;
      default: throw new Error(`Bloco desconhecido: ${block.op}`);
    }
  });
}

export function generateScreen(metadata, screen, design) {
  const index = new Map();
  const children = new Map();
  for (const view of design.views) {
    if (view.id === 'root' || index.has(view.id)) throw new Error(`ID reservado ou repetido: ${view.id}`);
    index.set(view.id, view);
    const parent = view.parent || 'root';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(view);
    for (const field of Object.keys(view)) {
      if (!commonViewFields.has(field) && !(field in styles[view.kind])) {
        throw new Error(`A propriedade ${field} é incompatível com ${view.kind}`);
      }
    }
  }
  for (const view of design.views) {
    const seen = new Set([view.id]);
    let parent = view.parent || 'root';
    while (parent !== 'root') {
      if (seen.size > 40 || seen.has(parent) || index.get(parent)?.kind !== 'LinearLayout') {
        throw new Error(`Hierarquia inválida em ${view.id}`);
      }
      seen.add(parent);
      parent = index.get(parent).parent || 'root';
    }
  }
  function render(parent, indent) {
    return (children.get(parent) || []).flatMap(view => {
      const attrs = [
        `android:id="@+id/${view.id}"`,
        `android:layout_width="${view.width || 'wrap_content'}"`,
        `android:layout_height="${view.height || 'wrap_content'}"`,
      ];
      if (view.background) attrs.push(`android:background="${view.background}"`);
      for (const field of Object.keys(styles[view.kind])) {
        const value = view[field] ?? (field === 'orientation' ? 'vertical' : undefined);
        if (value === undefined) continue;
        const encoded = ['text', 'hint'].includes(field) ? androidString(value) : xml(value);
        attrs.push(`android:${field}="${encoded}"`);
      }
      if (view.kind !== 'LinearLayout') return [`${indent}<${view.kind} ${attrs.join(' ')} />`];
      return [`${indent}<LinearLayout ${attrs.join(' ')}>`, ...render(view.id, indent + '    '),
        `${indent}</LinearLayout>`];
    });
  }
  const layout = ['<?xml version="1.0" encoding="utf-8"?>',
    '<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"',
    '    android:id="@+id/root" android:layout_width="match_parent"',
    '    android:layout_height="match_parent" android:orientation="vertical">',
    ...render('root', '    '), '</LinearLayout>', ''].join('\n');

  const java = [
    `package ${metadata.packageName};`, '',
    'import android.app.Activity;', 'import android.app.AlertDialog;', 'import android.content.Intent;',
    'import android.os.Bundle;', 'import android.view.View;', 'import android.widget.TextView;',
    'import android.widget.Toast;', '', `public class ${screen} extends Activity {`,
    '    @Override', '    protected void onCreate(Bundle state) {',
    '        super.onCreate(state);', `        setContentView(R.layout.${layoutName(screen)});`,
  ];
  for (const [view, blocks] of Object.entries(design.onClick || {})) {
    if (!index.has(view)) throw new Error(`Widget do clique inexistente: ${view}`);
    java.push(`        findViewById(R.id.${view}).setOnClickListener(new View.OnClickListener() {`,
      '            @Override public void onClick(View clicked) {',
      ...renderActions(blocks, index, `${screen}.this`).map(line => '                ' + line),
      '            }', '        });');
  }
  java.push(...renderActions(design.onCreate || [], index, 'this').map(line => '        ' + line),
    '    }', '}', '');
  return { java: java.join('\n'), layout };
}
