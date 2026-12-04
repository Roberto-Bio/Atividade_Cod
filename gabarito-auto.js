// Preenchimento local e seguro: nenhuma resposta é incorporada ao código público.
// As respostas são lidas do arquivo JSON PRIVADO escolhido pelo professor.
export function normalizeAnswer(value, count=4) {
  const n = typeof value === 'string' && /^[A-Ha-h]$/.test(value.trim())
    ? value.toUpperCase().charCodeAt(0)-65
    : (typeof value === 'number' ? value : (/^\d+$/.test(String(value)) ? Number(value) : NaN));
  return Number.isInteger(n) && n>=0 && n<count ? n : -1;
}

function norm(s) {
  return String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g,'');
}

function signature(question) {
  const opts=question?.options;
  if(!Array.isArray(opts) || opts.length<2 || opts.some(s=>!norm(s))) return '';
  return opts.map(norm).sort().join('|');
}

/**
 * Identifica uma questão pelas alternativas completas (não apenas pelo número
 * da questão), mesmo que a ordem seja diferente. Recusa combinações ambíguas.
 */
export function applyAnswerKey(targetQuestions, referenceQuestions, aCount=4) {
  if(!Array.isArray(targetQuestions)||!Array.isArray(referenceQuestions))
    return {matched:0,missing:Array.isArray(targetQuestions)?targetQuestions.length:0, ambiguous:0, questions:targetQuestions||[]};
  const keyMap=new Map();
  for(const item of referenceQuestions){
    const answer=normalizeAnswer(item.answer,item.options?.length||aCount);
    const sig=signature(item);
    if(!sig||answer<0) continue;
    if(!keyMap.has(sig)) keyMap.set(sig,[]);
    keyMap.get(sig).push(item);
  }
  let matched=0, ambiguous=0;
  const questions=targetQuestions.map(item=>{
    const s=signature(item), matches=keyMap.get(s)||[];
    if(matches.length!==1){if(matches.length>1) ambiguous++;return {...item,answer:-1};}
    const ref=matches[0];
    const keyCorrectText=norm(ref.options[normalizeAnswer(ref.answer,ref.options.length)]);
    const matchingIndices=item.options.map((opt,j)=>norm(opt)===keyCorrectText?j:-1).filter(j=>j>=0);
    if(matchingIndices.length!==1){ambiguous++;return {...item,answer:-1};}
    matched++;
    return {...item,answer:matchingIndices[0]};
  });
  return {matched,missing:questions.length-matched,ambiguous,questions};
}

export function countValidAnswers(questions,aCount=4){
  return (Array.isArray(questions)?questions:[]).filter(q=>normalizeAnswer(q.answer,aCount)>=0).length;
}
