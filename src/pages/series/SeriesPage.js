import SeriesService from '../../api/SeriesService.js';
import CataloguePage from '../catalogue/CataloguePage.js';

const adapter = {
    page: 'series', type: 'series', idKey: 'series_id',
    template: 'pages/series/series.html', all: 'allSeries', failed: 'failedSeries',
    id: item => item?.series_id ?? item?.id,
    load: () => Promise.all([SeriesService.getCategories(), SeriesService.getSeries()]),
};

export default class SeriesPage extends CataloguePage {
    static PAGE_ID = adapter.page;

    constructor(metrics, browse, family, appStyle) {
        super(adapter, metrics, browse, family, appStyle);
    }
}
