/**
 * React Router 的错误边界页面。
 *
 * 路由加载、loader 或渲染阶段抛出的错误会被 errorElement 接住；开发环境展示
 * 可诊断的错误详情，生产环境只展示用户可以执行的恢复操作，避免暴露内部信息。
 */
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import styles from './ErrorPage.module.scss';

function getErrorDetails(error: unknown): string {
  // React Router 的 Response 错误包含标准 HTTP 状态码和状态文本。
  if (isRouteErrorResponse(error)) {
    return `HTTP ${error.status} ${error.statusText}`.trim();
  }
  // 普通 JavaScript 异常优先使用 Error.message，通常比对象序列化更易读。
  if (error instanceof Error) return error.message;
  // 其他类型可能来自第三方库或非标准 throw，给出稳定的兜底描述。
  return '未知路由错误';
}

function RouteError(): React.JSX.Element {
  // useRouteError 只能在 RouterProvider 管理的错误元素中读取当前异常。
  const error = useRouteError();

  return (
    <main className={styles.container} aria-labelledby='route-error-title'>
      <section className={styles.card} role='alert'>
        <h1 id='route-error-title' className={styles.title}>
          页面加载失败
        </h1>
        <p className={styles.description}>页面遇到了无法恢复的错误，可以返回首页或重新加载应用。</p>
        {/* DEV 由 Vite 在构建时替换；生产包不会把内部错误信息渲染给最终用户。 */}
        {import.meta.env.DEV ? <pre className={styles.details}>{getErrorDetails(error)}</pre> : null}
        <div className={styles.actions}>
          <Link className={styles.action} to='/'>
            返回首页
          </Link>
          <button
            className={`${styles.action} ${styles.secondaryAction}`}
            type='button'
            // 重新加载会重新请求入口和路由分包，适合处理一次性的网络或缓存异常。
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
