import Navigation, { MobileNavigation } from "#components/navigation/index";
import Toolbar from "#components/toolbar/index";
import Footer from "./footer";
import style from "./layout.module.scss";
// import Navbar from "./navbar";
import Sidebar from "./sidebar";
import { NavLink, Outlet, useLocation } from "react-router";

export function MainLayout() {
	const location = useLocation();

	return (
		<div className={style.layout}>
			<header className={style.header}>
				<span className={style.header__main}>
					<NavLink
						to="/"
						className={style.header__main__link}
						viewTransition={location.pathname !== "/"}
					>
						<span className={style.header__main__link__icon}>&gt;</span>
						<span className={style.header__main__link__text}>connor_bray</span>
						<span className={style.header__main__link__cursor}>_</span>
					</NavLink>
				</span>
			</header>
			<div className={style.container}>
				{/* <Navbar /> */}
				<Navigation />
				<div className={style.content}>
					<div className={style.content__spacer}>
						<main className={style.content__spacer__main}>
							<Outlet />
						</main>
					</div>
				</div>
				<Sidebar />
			</div>
			<Toolbar />
			<Footer />
			<MobileNavigation />
		</div>
	);
}

export default MainLayout;
