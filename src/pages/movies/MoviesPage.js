import VodService from '../../api/VodService.js';
import CataloguePage from '../catalogue/CataloguePage.js';

const adapter = {
    page: 'movies', type: 'movie', idKey: 'stream_id',
    template: 'pages/movies/movies.html', all: 'allMovies', failed: 'failedMovies',
    id: item => item?.stream_id ?? item?.id,
    load: () => Promise.all([VodService.getCategories(), VodService.getStreams()]),
};

export default class MoviesPage extends CataloguePage {
    static PAGE_ID = adapter.page;

    constructor(metrics, browse, family, appStyle) {
        super(adapter, metrics, browse, family, appStyle);
    }
}
