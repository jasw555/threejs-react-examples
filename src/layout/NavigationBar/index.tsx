import { useMemo, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { CESIUM_EXAMPLES } from "@/cesium/examples";
import { THREE_EXAMPLES } from "@/three/examples";
import { getExampleEngine, type ExampleEngine } from "./navigation";
import styles from "./index.module.scss";

interface NavigationExample {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  path: string;
}

const CESIUM_NAVIGATION: NavigationExample[] = CESIUM_EXAMPLES.map(
  (example): NavigationExample => ({ ...example, path: `/cesium/${example.id}` }),
);

/** 目录保持纯元数据，搜索和引擎切换不会提前下载对应的 3D 引擎。 */
function NavigationBar(): React.JSX.Element {
  const location = useLocation();
  const engine = getExampleEngine(location.pathname);
  // 两个引擎分别保存查询，切换后可继续先前的检索，不把 Three.js 的关键词带入 Cesium。
  const [queries, setQueries] = useState<Record<ExampleEngine, string>>({ three: "", cesium: "" });
  const examples = engine === "cesium" ? CESIUM_NAVIGATION : THREE_EXAMPLES;
  const query = queries[engine];
  const filtered = useMemo((): NavigationExample[] => {
    const search = query.trim().toLocaleLowerCase();
    return examples.filter((example): boolean => (
      [example.name, example.category, example.description, ...example.tags]
        .join(" ").toLocaleLowerCase().includes(search)
    ));
  }, [examples, query]);
  const groups = useMemo((): Map<string, NavigationExample[]> => {
    const result = new Map<string, NavigationExample[]>();
    filtered.forEach((example): void => {
      const group = result.get(example.category) ?? [];
      group.push(example);
      result.set(example.category, group);
    });
    return result;
  }, [filtered]);

  return (
    <div className={styles.container}>
      <Link className={styles.brand} to="/" aria-label="WebGL 示例首页">
        <span className={styles.brandIcon} aria-hidden="true">W</span>
        <span><strong>WebGL 示例</strong><small>EXPLORE IN 3D</small></span>
      </Link>

      <div className={styles.engines} role="group" aria-label="切换示例引擎">
        <Link to="/orbit-controls" className={engine === "three" ? styles.engineActive : ""} aria-current={engine === "three" ? "true" : undefined}>
          Three.js <span>{THREE_EXAMPLES.length}</span>
        </Link>
        <Link to="/cesium/globe" className={engine === "cesium" ? styles.engineActive : ""} aria-current={engine === "cesium" ? "true" : undefined}>
          Cesium <span>{CESIUM_EXAMPLES.length}</span>
        </Link>
      </div>

      <label className={styles.search}>
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" /></svg>
        <input type="search" aria-label={`搜索 ${engine === "cesium" ? "Cesium" : "Three.js"} 示例`} placeholder="搜索示例、分类…" value={query} onChange={(event): void => setQueries({ ...queries, [engine]: event.target.value })} />
      </label>

      <div className={styles.menus}>
        {Array.from(groups, ([category, items]): React.JSX.Element => (
          <section className={styles.group} key={category} aria-label={category}>
            <h2>{category}<span>{items.length}</span></h2>
            <ul>
              {items.map((item): React.JSX.Element => (
                <li key={item.id}>
                  <NavLink end to={item.path} title={item.description || item.name} className={({ isActive }): string => `${styles.menu} ${isActive ? styles.menuActive : ""}`}>
                    <span className={styles.menuDot} aria-hidden="true" />
                    <span>{item.name}</span>
                    <span className={styles.menuArrow} aria-hidden="true">›</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {filtered.length === 0 && <p className={styles.empty} role="status">未找到匹配的示例<br /><span>试试其他名称或分类</span></p>}
      </div>

      <div className={styles.footer}><span className={styles.statusDot} />{examples.length} 个示例<span>自由探索三维世界</span></div>
    </div>
  );
}

export default NavigationBar;
