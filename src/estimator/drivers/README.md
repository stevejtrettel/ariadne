# estimator/drivers/  [mostly reserved]

Interchangeable orchestrations of a render: **mc** (independent samples, now);
**mlt / pssmlt** (Markov chain over path space), **progressive** (photon-mapping
passes) later. A driver decides how samples are generated and fed to the film;
the estimator itself stays a pure *sample → contribution-set* function, so a
driver can intercept the strategy→film edge without touching it.
