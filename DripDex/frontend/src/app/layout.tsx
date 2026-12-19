import './globals.css';import type {Metadata} from 'next';
export const metadata:Metadata={title:'MiClóset',description:'Tu guardarropa digital',manifest:'/manifest.json',themeColor:'#20201f'};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="es"><body>{children}<script dangerouslySetInnerHTML={{__html:"if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'))"}}/></body></html>}
