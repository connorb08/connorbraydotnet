import type {
	Album as Gallery_Album,
	Label as Gallery_Label,
	Photo as Gallery_Photo,
	PhotoAlbum as Gallery_PhotoAlbum,
	PhotoLabel as Gallery_PhotoLabel,
} from "./Gallery";
import type {
	Definition as Queens_Definition,
	Game as Queens_Game,
	Logs as Queens_Logs,
	Solution as Queens_Solution,
} from "./Queens";

export type Database = {
	Queens_Definition: Queens_Definition;
	Queens_Game: Queens_Game;
	Queens_Solution: Queens_Solution;
	Queens_Logs: Queens_Logs;
	Gallery_Photo: Gallery_Photo;
	Gallery_Album: Gallery_Album;
	Gallery_PhotoAlbum: Gallery_PhotoAlbum;
	Gallery_Label: Gallery_Label;
	Gallery_PhotoLabel: Gallery_PhotoLabel;
};
