import {readFile,writeFile} from 'node:fs/promises';
const get = name => readFile(new URL('src/'+name,import.meta.url),'utf8');
const [html,css,...scripts]=await Promise.all(['index.html','style.css','core.js','sample.js','ui.js'].map(get));
if (scripts.some(s=>/<\/script\b/i.test(s))) throw Error('Source includes a script closing tag.');
await writeFile(new URL('Grantglass.html',import.meta.url),html.replace('/*@@CSS@@*/',()=>css).replace('/*@@JS@@*/',()=>'{\n'+scripts.join('\n')+'\n}'));
