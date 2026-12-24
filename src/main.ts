import { createApp } from 'vue';
import { createPinia } from 'pinia';
// 模板中的 <el-*> 组件及其样式由 unplugin-vue-components 按需引入；
// 在脚本里直接使用的 ElMessage / ElMessageBox / ElImage 需要在这里引入样式。
import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/image/style/css';
import 'element-plus/es/components/image-viewer/style/css';
import App from './App.vue';
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import './styles/index.scss';

const app = createApp(App);

app.use(createPinia());
app.mount('#app');
