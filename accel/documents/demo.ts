// All Arabic needs a native reader.
export function example(kind='presentation', language='en'){
  const ar=language==='ar'
  return {requestId:'b6715318-e778-4f86-89a9-7c53736a22d0',taskId:'demo',employeeKey:'sample',
    kind,language,formats:[kind==='presentation'?'pptx':'docx','pdf'],brand:{name:'Vale Studio',colors:['#00786B','#A9BCCA']},
    blocks:[
      {type:'title',content:ar?'عرض التدريب':'Training offer',factIds:[]},
      {type:'text',content:ar?'تشمل الخطة ورشتين.':'The plan includes two workshops.',factIds:['scope']},
      {type:'list',content:ar?['التصميم','المراجعة']:['Design','Review'],factIds:[]},
      {type:'table',content:ar?[['الخطة','السعر'],['Vale 2','١٢٠']]:[['Plan','Price'],['Vale 2','120']],factIds:['price']},
      {type:'call_to_action',content:ar?'اختر الموعد.':'Choose a date.',factIds:[]}
    ]}
}
