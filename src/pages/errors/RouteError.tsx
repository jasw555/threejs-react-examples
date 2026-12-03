import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import styles from './ErrorPage.module.scss';

function getErrorDetails(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    return `HTTP ${error.status} ${error.statusText}`.trim();
  }
  if (error instanceof Error) return error.message;
  return '未知路由错误';
}

function RouteError(): React.JSX.Element {
  const error = useRouteError();

  return (
    <main className={styles.container} aria-labelledby='route-error-title'>
      <section className={styles.card} role='alert'>
        <h1 id='route-error-title' className={styles.title}>
          页面加载失败
        </h1>
        <p className={styles.description}>请重新加载页面，或返回首页打开其他示例。</p>
        {import.meta.env.DEV ? <pre className={styles.details}>{getErrorDetails(error)}</pre> : null}
        <div className={styles.actions}>
          <Link className={styles.action} to='/'>
            返回首页
          </Link>
          <button
            className={`${styles.action} ${styles.secondaryAction}`}
            type='button'
            onClick={() => window.location.reload()}
          >
            重新加载
          </button>
        </div>
      </section>
    </main>
  );
}

export default RouteError;
