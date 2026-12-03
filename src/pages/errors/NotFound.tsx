/**
 * 404 页面。
 *
 * 通配路由和“没有可用默认页”的根路由都会使用这个页面。它不依赖业务数据，
 * 因此即使路由配置不完整，也始终能提供返回入口。
 */
import { Link } from 'react-router-dom';
import styles from './ErrorPage.module.scss';

function NotFound(): React.JSX.Element {
  return (
    // section 通过 aria-labelledby 把标题和错误页面语义关联起来，方便读屏器定位内容。
    <section className={styles.container} aria-labelledby='not-found-title'>
      <div className={styles.card}>
        <h1 id='not-found-title' className={styles.title}>
          页面不存在
        </h1>
        <p className={styles.description}>当前地址没有对应页面，请检查链接或返回首页。</p>
        <div className={styles.actions}>
          <Link className={styles.action} to='/'>
            返回首页
          </Link>
        </div>
      </div>
    </section>
  );
}

export default NotFound;
