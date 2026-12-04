export const migrationLoaders = {
	"0001_create_queens": () => import("./0001_create_queens"),
	"0002_seed_queens": () => import("./0002_seed_queens"),
	"0003_create_gallery": () => import("./0003_create_gallery"),
};
