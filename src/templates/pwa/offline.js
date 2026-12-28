const retry = document.querySelector('button')
retry.addEventListener('click', () => location.reload())
let language = navigator.language
try {
  language = localStorage.getItem('i18nextLng') || language
} catch {
  // Follow the browser language when storage is unavailable.
}
if (language.startsWith('es')) {
  document.documentElement.lang = 'es'
  document.title = document.querySelector('h1').textContent = 'Sin conexión'
  document.querySelector('p').textContent = 'Comprueba tu conexión e inténtalo de nuevo.'
  retry.textContent = 'Reintentar'
}
