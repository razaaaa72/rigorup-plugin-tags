import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {pdfBytes} from '../test/helpers/pdf.js';

// Read-only platform calls. Never print configuration, identity or raw errors.
const root=resolve(process.argv[2]??'.');
const config=JSON.parse(await readFile(join(root,'mcp_config.json'),'utf8')).mcpServers.questions;
const env={...process.env,...config.env};
delete env.RIGORUP_UPDATE_REPO;
const client=new Client({name:'rigorup-local-verification',version:'1'});
const dir=await mkdtemp(join(tmpdir(),'rigorup-runtime-check-'));
try {
  const transport=new StdioClientTransport({command:process.execPath,args:[join(root,'server/dist/cli.js')],env,stderr:'pipe'});
  await client.connect(transport);
  let cursor, tools=[];
  do {const page=await client.listTools(cursor?{cursor}:{});tools.push(...page.tools);cursor=page.nextCursor;} while(cursor);
  const names=new Set(tools.map(t=>t.name));
  const required=['rigorup_readiness','whoami','find_course','get_course_tree','read_pdf','start_job','save_questions',
    'save_question_trees','fix_question','start_audit','audit_questions','write_report',
    'create_tests','create_diagnostic_test','inspect_picture_reference','classify_picture_reference','prepare_picture_request',
    'picture_request_status','list_picture_requests','claim_host_picture_request','import_prepared_picture',
    'generate_prepared_google_picture','review_picture_candidate','upload_picture_candidate','verify_picture_attachment'];
  const call=async(name,args={})=>{
    if(!names.has(name)) return {missing:true};
    try {const r=await client.callTool({name,arguments:args});return {ok:!r.isError,data:r.structuredContent,
      text:r.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n')??''};}
    catch {return {ok:false};}
  };
  const readiness=await call('rigorup_readiness');
  const who=await call('whoami');
  const courses=await call('find_course',{name:'Biology 9700'});
  const guide=await call('workflow_guide',{workflow:'qa'});
  const classification=await call('classify_picture_reference',{description:'Light micrograph of a plant stem cross-section'});
  const pdf=join(dir,'synthetic.pdf');await writeFile(pdf,pdfBytes([['Synthetic runtime check']]));
  const read=await call('read_pdf',{path:pdf,images:false});
  console.log(JSON.stringify({root,tool_count:tools.length,missing:required.filter(n=>!names.has(n)),
    readiness:{ok:readiness.ok,version:readiness.data?.plugin_version,authentication:readiness.data?.authentication,
      environment:readiness.data?.environment??readiness.data?.env},
    whoami:{ok:who.ok,signed_in:who.ok && /signed in/i.test(who.text) && !/not signed in/i.test(who.text)},
    course_lookup:{ok:courses.ok,found_candidates:courses.ok && !/no course/i.test(courses.text)},
    qa_guide:{ok:guide.ok},classification:{ok:classification.ok,reference_route:/reference_image/.test(JSON.stringify(classification.data??classification.text))},
    synthetic_pdf_read:{ok:read.ok,matched:/Synthetic runtime check/.test(read.text??'')}},null,2));
} finally {await client.close().catch(()=>{});await rm(dir,{recursive:true,force:true});}
