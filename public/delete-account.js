'use strict';
document.getElementById('f').onsubmit=async function(e){e.preventDefault();var m=document.getElementById('msg');m.textContent='...';
      var fd=Object.fromEntries(new FormData(this));try{var r=await fetch('/api/account/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fd)});
      var j=await r.json().catch(function(){return{}});if(r.ok){m.style.color='#16A34A';m.textContent='تم حذف حسابك نهائياً.';this.reset();}else{m.style.color='#DC2626';m.textContent=j.error||'تعذّر الحذف';}}
      catch(_){m.style.color='#DC2626';m.textContent='تعذّر الاتصال';}};
