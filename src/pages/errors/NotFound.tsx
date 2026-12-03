import { Link } from 'react-router-dom';
import styles from './ErrorPage.module.scss';

function NotFound(): React.JSX.Element {
  return (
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
