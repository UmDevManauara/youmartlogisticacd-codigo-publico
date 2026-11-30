/* Página pública de instalação: sem login, consultas ou comandos operacionais. */
const botao=document.getElementById('instalar');
const statusInstalacao=document.getElementById('status');
let pedido=null;
function instalado(){
  botao.hidden=true;
  statusInstalacao.textContent='Aplicativo instalado. Abra o App Separação pelo ícone na tela inicial.';
}
window.addEventListener('beforeinstallprompt',evento=>{
  evento.preventDefault();pedido=evento;botao.hidden=false;
  statusInstalacao.textContent='Toque em Instalar aplicativo para adicionar o App Separação ao seu dispositivo.';
});
botao.addEventListener('click',async()=>{
  if(!pedido)return;
  const atual=pedido;pedido=null;botao.hidden=true;
  try{await atual.prompt();const escolha=await atual.userChoice;
    statusInstalacao.textContent=escolha.outcome==='accepted'?'Instalação solicitada. Aguarde a confirmação do dispositivo.':'Você pode instalar depois pelo menu do navegador.';
  }catch{statusInstalacao.textContent='Use as instruções abaixo para instalar pelo menu do navegador.';}
});
window.addEventListener('appinstalled',instalado);
if(window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)instalado();
if(/iPad|iPhone|iPod/.test(navigator.userAgent))document.getElementById('ios').open=true;
else if(/Android/.test(navigator.userAgent))document.getElementById('android').open=true;
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{
  if(!pedido)statusInstalacao.textContent='Se a opção de instalação não aparecer, recarregue esta página no navegador do celular e siga as instruções abaixo.';
});
