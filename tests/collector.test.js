const test=require('node:test');const assert=require('node:assert/strict');
const {collectQuestions,linkAndNormalizeCandidates}=require('../server/collector.cjs');
const catalog={cargos:[],materias:[],questoes:[]};
const question={enunciado:'Qual o resultado desta questão de prova oficial?',alternativas:['Alternativa primeira','Alternativa segunda'],gabarito:'B',explicacao:'Explicação a conferir.',banca:'FGV',prova:'PMERJ Soldado',ano:'2024',cargoSugerido:'Soldado',materiaSugerida:'Português'};
function fake(){let calls=[];return {calls,models:{generateContent:async params=>{calls.push(params);const isStructured=params.config.responseMimeType==='application/json';return isStructured?{text:JSON.stringify([question])}:{text:'Questão e alternativas extraídas da fonte de teste.',candidates:[{groundingMetadata:{groundingChunks:[]}}]};}}};}
test('coleta busca, URL e PDF/texto com modelo compatível e sem requisições diretas para URLs',async()=>{
 let ai=fake(),r=await collectQuestions({mode:'search',bancas:['FGV'],quantidade:1,catalog},ai);assert.equal(r.candidates.length,1);assert.equal(ai.calls.length,2);assert.equal(ai.calls[0].model,'gemini-2.5-flash');assert.ok(ai.calls[0].config.tools[0].googleSearch);
 ai=fake();r=await collectQuestions({mode:'url',url:'https://example.com/prova',quantidade:1,catalog},ai);assert.equal(r.candidates.length,1);assert.ok(ai.calls[0].config.tools[0].urlContext);assert.equal(r.candidates[0].fonte,'https://example.com/prova');
 ai=fake();r=await collectQuestions({mode:'text_pdf',rawText:'Questão texto de prova com alternativas.',quantidade:1,catalog},ai);assert.equal(r.candidates.length,1);
 ai=fake();r=await collectQuestions({mode:'text_pdf',pdfBase64:'data:application/pdf;base64,JVBERi0xLjQ=',quantidade:1,catalog},ai);assert.equal(r.candidates.length,1);assert.equal(ai.calls[0].contents.parts[0].inlineData.mimeType,'application/pdf');
});
test('sem gabarito não inventa A nem trata comentário como oficial',()=>{
 const result=linkAndNormalizeCandidates([{...question,gabarito:'',explicacao:'',prova:''}],catalog);
 assert.equal(result[0].gabarito,'');assert.equal(result[0].prova,'');assert.match(result[0].explicacao,/Confira/);
});
test('URL inválida e PDF demasiado grande são recusados',async()=>{
 const ai=fake();await assert.rejects(collectQuestions({mode:'url',url:'http://127.0.0.1/admin',catalog},ai),/não permitido/);
 await assert.rejects(collectQuestions({mode:'text_pdf',pdfBase64:'x'.repeat(2800001),catalog},ai),/limite/);
});
